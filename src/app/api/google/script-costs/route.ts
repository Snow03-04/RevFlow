import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { googleScriptToken } from "@/lib/google/script";
import { safeEqual } from "@/lib/crypto";
import { resolveFx } from "@/lib/fx";
import { recomputeDailyMetrics } from "@/lib/metrics";
import { projectPnlMonth } from "@/lib/trackers/pnl-import";
import { round2 } from "@/lib/profit";
import { storeLabel } from "@/lib/utils";
import { ScriptCampaign, saveScriptCampaigns, parseScriptCampaignId } from "@/lib/google/script-campaigns";
import { googleExpenseAccount, scriptAccountDays } from "@/lib/google/account-expenses";
import { googleLabelStore } from "@/lib/google/store-labels";
import { getStoreCurrency } from "@/lib/queries";
import { selectAllByUser } from "@/lib/supabase/paginate";
import { invalidateSyncedViews } from "@/lib/sync/invalidate";
import { saveGoogleCollectionLinks } from "@/lib/google/collection-links";
import { ScriptCampaignChange, saveGoogleChanges } from "@/lib/google/change-history";
import { ScriptBudget, saveBudgetSnapshot } from "@/lib/google/budget-snapshots";

export const maxDuration = 60;
export const dynamic = "force-dynamic";

const Body = z.object({
  user: z.string().uuid(),
  store: z.string().uuid(),
  token: z.string().min(1),
  currency: z.string().length(3).optional(),
  customerId: z.string().regex(/^[\d-]{5,20}$/).optional(),
  version: z.number().int().min(1).max(5).optional(),
  changes: z.array(ScriptCampaignChange).max(50000).optional(),
  dailyBudget: ScriptBudget.optional().catch(undefined),
  campaigns: z.array(ScriptCampaign).max(50000).optional(),
  targets: z.array(z.object({ id: z.string().regex(/^\d+$/).max(30), finalUrls: z.array(z.string().url().max(8192)).max(1000) })).max(10000).optional(),
  days: z
    .array(
      z.object({
        date: z.string().date(),
        cost: z.number().finite().min(0),
      }),
    )
    .min(1)
    .max(62),
}).superRefine((body, ctx) => {
  if (body.campaigns !== undefined && !body.customerId) ctx.addIssue({ code: "custom", message: "customerId required" });
  if (body.changes !== undefined && !body.customerId) ctx.addIssue({ code: "custom", message: "customerId required for changes" });
  const dates = new Set(body.days.map((d) => d.date));
  if (dates.size !== body.days.length || body.campaigns?.some((c) => !dates.has(c.date))) ctx.addIssue({ code: "custom", message: "invalid campaign dates" });
  const keys = body.campaigns?.map((c) => `${c.id}:${c.date}`) ?? [];
  if (body.campaigns?.some((c) => c.grossCost != null && c.cost > c.grossCost + 0.01)) ctx.addIssue({ code: "custom", message: "paid cost exceeds gross cost" });
  if (new Set(keys).size !== keys.length) ctx.addIssue({ code: "custom", message: "duplicate campaign day" });
  if (body.targets) {
    const ids = new Set(body.campaigns?.map((c) => c.id));
    if (!body.customerId || new Set(body.targets.map((t) => t.id)).size !== body.targets.length || body.targets.some((t) => !ids.has(t.id))) {
      ctx.addIssue({ code: "custom", message: "invalid campaign targets" });
    }
  }
});

/** "53.89" → "53,89" — the format the hand-typed despesas already use. */
function formatAmount(n: number): string {
  return n.toFixed(2).replace(".", ",");
}

/**
 * Receives a store's daily Google Ads cost from the Google Ads Script (see
 * lib/google/script.ts) and keeps one expense per store, account and day.
 * Separate accounts must add together, never replace each other's costs.
 */
export async function POST(request: NextRequest) {
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ ok: false, error: "invalid body" }, { status: 400 });
  }
  const { user, store, token, currency, days, campaigns, customerId, targets } = parsed.data;

  if (!safeEqual(token, googleScriptToken(user, store))) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }

  const admin = createAdminClient();
  const [{ data: shop }, { data: settings }] = await Promise.all([
    admin
      .from("shopify_connections")
      .select("shop_name, shop_domain")
      .eq("id", store)
      .eq("user_id", user)
      .maybeSingle(),
    admin
      .from("settings")
      .select("currency")
      .eq("user_id", user)
      .maybeSingle(),
  ]);
  if (!shop) {
    return NextResponse.json({ ok: false, error: "store not found" }, { status: 404 });
  }
  const account = customerId?.replace(/\D/g, "") ?? null;
  const timeline = account ? await scriptAccountDays(admin, user, account) : null;
  if (timeline?.stores.size && !timeline.stores.has(store)) {
    return NextResponse.json({ ok: false, error: "Esta conta Google já está associada a outra loja. Corrige a associação antes de importar." }, { status: 409 });
  }

  // Manual entries are stored in the display currency (see addManualEntry).
  const displayCurrency = settings?.currency ?? "USD";
  const fx = await resolveFx(currency ?? displayCurrency, displayCurrency, {
    required: true,
  });

  const prefix = `Google ${storeLabel(shop.shop_name, shop.shop_domain)}`;

  // Never book a day that hasn't started yet anywhere (clock skew / bad input).
  const latest = new Date(Date.now() + 36 * 3600 * 1000).toISOString().slice(0, 10);
  const started = days.filter((d) => d.date <= latest);
  // After a handover each store's script only books the days it holds.
  const wanted = started.filter((d) => !timeline || timeline.accepts(store, d.date));
  if (wanted.length === 0) {
    // The script treats a reply without campaign counts as an outdated receiver.
    return NextResponse.json({ ok: true, changed: 0, ...(started.length && campaigns ? { campaignRows: 0, collectionLinks: 0 } : {}) });
  }

  const dates = wanted.map((d) => d.date).sort();
  if (account && currency && parsed.data.dailyBudget && dates.includes(parsed.data.dailyBudget.date)) {
    try { await saveBudgetSnapshot(admin, user, account, { ...parsed.data.dailyBudget, storeId: store, currency: currency.toUpperCase() }); }
    catch { console.warn("Google budget observation unavailable; costs still import."); }
  }
  const [stores, entries, totals] = await Promise.all([
    selectAllByUser<{ id: string; shop_name: string | null; shop_domain: string }>(admin, "shopify_connections", "id,shop_name,shop_domain", user),
    selectAllByUser<{ id: string; date: string; amount: number; label: string | null; currency: string | null; updated_at: string }>(admin, "manual_entries", "id,date,amount,label,currency,updated_at", user,
      (q) => q.eq("kind", "expense").gte("date", dates[0]).lte("date", dates[dates.length - 1]).order("created_at")),
    selectAllByUser<{ date: string; updated_at: string }>(admin, "daily_metrics", "date,updated_at", user,
      (q) => q.eq("shopify_connection_id", store).gte("date", dates[0]).lte("date", dates[dates.length - 1])),
  ]);
  const totalUpdated = new Map(totals.map((row) => [row.date, Date.parse(row.updated_at)]));
  const storeEntries = entries.filter((e) => googleLabelStore(e.label, stores) === store);
  const legacy = storeEntries.filter((e) => !googleExpenseAccount(e.label));
  if (!account && storeEntries.some((e) => googleExpenseAccount(e.label))) {
    return NextResponse.json({ ok: false, error: "Atualiza o script para identificar a conta Google; existem custos separados por conta." }, { status: 409 });
  }
  // Old labels identify only a store. Upgrade them automatically only when the
  // sender is its sole known account; otherwise preserve the data for reconciliation.
  if (account && legacy.some((e) => dates.includes(e.date))) {
    const known = await selectAllByUser<{ campaign_id: string }>(admin, "google_campaigns", "campaign_id", user,
      (q) => q.like("campaign_id", `%:${store}:%`));
    const accounts = new Set(known.flatMap((r) => {
      const parsed = parseScriptCampaignId(r.campaign_id);
      return parsed ? [parsed.customerId] : [];
    }));
    if ([...accounts].some((id) => id !== account)) {
      return NextResponse.json({ ok: false, error: "Os custos antigos desta loja precisam de ser separados pelas contas Google antes desta importação." }, { status: 409 });
    }
  }
  const existing = storeEntries.filter((e) => !googleExpenseAccount(e.label) || googleExpenseAccount(e.label) === account);

  let campaignRows: number | undefined;
  let collectionLinks: number | undefined;
  let grossSpendImported: boolean | undefined;
  let changeHistoryImported: boolean | undefined;
  if (campaigns !== undefined && customerId) {
    if ((parsed.data.version ?? 0) >= 4) {
      const { error } = await admin.from("google_campaigns").select("gross_spend").eq("user_id", user).limit(1);
      if (error && !(["42703", "PGRST204"].includes(error.code) && error.message.includes("gross_spend"))) throw error;
      grossSpendImported = !error;
    }
    const storeCurrency = await getStoreCurrency(admin, user, store) ?? displayCurrency;
    const campaignFx = await resolveFx(currency ?? displayCurrency, storeCurrency, { required: true });
    campaignRows = await saveScriptCampaigns(admin, { userId: user, storeId: store, customerId, dates,
      campaigns: campaigns.filter((c) => dates.includes(c.date)), fx: campaignFx, storeGrossSpend: grossSpendImported });
    if (targets) collectionLinks = await saveGoogleCollectionLinks(admin, { userId: user, storeId: store, customerId, targets });
  }
  if (parsed.data.changes && customerId) {
    try {
      changeHistoryImported = await saveGoogleChanges(admin, { userId: user, storeId: store, customerId,
        currency: currency ?? displayCurrency, changes: parsed.data.changes });
    } catch {
      // A history outage must not prevent account expenses from reaching Finance.
      changeHistoryImported = false;
      console.warn("Google change history could not be saved; continuing cost import.");
    }
  }

  const summary = { inserted: 0, updated: 0, removed: 0, unchanged: 0 };
  const changed: string[] = [];

  for (const day of wanted) {
    const amount = round2(day.cost * fx);
    const label = account ? `${prefix} · conta ${account} · ${formatAmount(amount)}` : `${prefix} ${formatAmount(amount)}`;
    const [keep, ...extras] = (existing ?? []).filter((e) => e.date === day.date);

    if (!keep) {
      if (amount <= 0 && !account) continue; // Account zeros also confirm billing coverage.
      const { error } = await admin.from("manual_entries").insert({
        user_id: user,
        date: day.date,
        kind: "expense",
        amount,
        currency: displayCurrency,
        label,
      });
      if (error) throw error;
      summary.inserted++;
      changed.push(day.date);
      continue;
    }

    let dayChanged = false;
    if (round2(Number(keep.amount)) !== amount || keep.currency !== displayCurrency || keep.label !== label) {
      const { error } = await admin
        .from("manual_entries")
        .update({ amount, currency: displayCurrency, label })
        .eq("id", keep.id);
      if (error) throw error;
      summary.updated++;
      dayChanged = true;
    }
    if (extras.length > 0) {
      const { error } = await admin
        .from("manual_entries")
        .delete()
        .in("id", extras.map((e) => e.id));
      if (error) throw error;
      summary.removed += extras.length;
      dayChanged = true;
    }
    if (dayChanged) changed.push(day.date);
    else {
      summary.unchanged++;
      // A timed-out import may already have saved its expenses. An identical
      // retry must repair the missing/older totals without booking them twice.
      const projectedAt = totalUpdated.get(day.date);
      if (projectedAt === undefined || Date.parse(keep.updated_at) > projectedAt) changed.push(day.date);
    }
  }

  // Raw costs are durable now. Invalidate before projection so a slow report
  // cannot leave Finance showing the previous import.
  invalidateSyncedViews();

  // Only this store's totals changed. Recomputing every connected store here
  // made even a one-day import exceed Netlify's 30-second request limit.
  // Keep the complete reporting window, scoped to the authenticated store.
  let recomputed: { from: string; to: string } | null = null;
  if (changed.length > 0) {
    changed.sort();
    recomputed = { from: changed[0], to: changed[changed.length - 1] };
    try {
      await recomputeDailyMetrics(admin, user, recomputed, { storeId: store });
      const { data: pnl } = await admin
        .from("pnl_settings")
        .select("user_id")
        .eq("user_id", user)
        .maybeSingle();
      if (pnl) {
        const months = new Set(changed.map((d) => d.slice(0, 7)));
        for (const ym of months) {
          await projectPnlMonth(admin, user, Number(ym.slice(0, 4)), Number(ym.slice(5, 7)));
        }
      }
    } catch {
      recomputed = null;
      console.warn("Google costs saved; store totals need a scheduled retry.");
    }
  }

  invalidateSyncedViews();
  return NextResponse.json({ ok: true, ...summary, recomputed, campaignRows, collectionLinks, grossSpendImported, changeHistoryImported });
}
