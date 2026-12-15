import { z } from "zod";
import { dateSchema } from "./model";

export const domainSchema = z.string().regex(/^[a-z0-9][a-z0-9-]*\.myshopify\.com$/);
const name = z.string().trim().min(1).max(150);
export const cadence = {
  month: "mês", days30: "30 dias", year: "ano", week: "semana", quarter: "trimestre",
} as const;
const price = z.object({
  amount: z.number().positive().max(9999999).refine(n => Math.abs(n * 100 - Math.round(n * 100)) < 0.00001),
  currency: z.string().regex(/^[A-Z]{3}$/),
  interval: z.enum(["month", "days30", "year", "week", "quarter"]),
}).strict();

const plan = z.object({ name, price, promoEnd: dateSchema.optional() }).strict();
const app = z.object({
  name, price: price.optional(), usage: z.boolean(), trialEnd: dateSchema.optional(), renews: dateSchema.optional(),
}).strict().refine(a => a.price || a.usage || a.trialEnd, "Falta o tipo de cobrança.");
export const billingDetails = z.object({
  plan, apps: z.array(app).max(250),
}).strict().refine(x => new Set(x.apps.map(a => a.name.toLowerCase())).size === x.apps.length, "App repetida.");

export const reading = z.object({
  domain: domainSchema, count: z.number().int().min(0).max(250), details: billingDetails,
}).strict().refine(x => x.count === x.details.apps.length, "Lista de apps incompleta.");
export type Charge = z.infer<typeof price>;
export type AppCharge = z.infer<typeof app>;
export type BillingStore = {
  id: string; label: string; domain: string; planName: string | null;
  details: z.infer<typeof billingDetails> | null; syncedAt: string | null;
  status: "synced" | "stale" | "pending" | "unavailable" | "changed";
};

export function assembleStore(
  store: Pick<BillingStore, "id" | "label" | "domain">,
  data: { plan: unknown; apps: unknown; synced_at: string } | undefined,
  today: string, now: number, livePlan: string | null = null,
): BillingStore {
  const parsed = data && billingDetails.safeParse({ plan: data.plan, apps: data.apps });
  const details = parsed?.success ? parsed.data : null;
  const syncedAt = details && data ? data.synced_at : null;
  const age = syncedAt ? now - Date.parse(syncedAt) : Infinity;
  const planName = livePlan || details?.plan.name || null;
  // Never project a promotional price or an old trial beyond its confirmed period.
  const expired = details && ((details.plan.promoEnd && details.plan.promoEnd < today) ||
    details.apps.some(a => (a.trialEnd && a.trialEnd < today) || (a.renews && a.renews < today)));
  const status = !details ? (livePlan ? "pending" : "unavailable")
    : planName !== details.plan.name ? "changed"
    : expired || !Number.isFinite(age) || age < -60000 || age > 36 * 3600000 ? "stale" : "synced";
  return { ...store, details, planName, status, syncedAt };
}

export function subscriptionSummary(stores: BillingStore[]) {
  const totals = new Map<string, Charge>();
  const dates: { label: string; item: string; date: string; event: string; id: string }[] = [];
  let apps = 0, trials = 0, usage = 0, synced = 0;
  function add(p: Charge) {
    // Use cents and keep calendar months, 30-day cycles and currencies separate.
    const key = p.interval + p.currency;
    const cents = Math.round(p.amount * 100) + Math.round((totals.get(key)?.amount ?? 0) * 100);
    totals.set(key, { ...p, amount: cents / 100 });
  }
  for (const { id, label, details, status } of stores) {
    if (!details || status !== "synced") continue;
    synced++;
    add(details.plan.price);
    if (details.plan.promoEnd) dates.push({ id, label, item: details.plan.name, date: details.plan.promoEnd, event: "Fim da promoção" });
    for (const a of details.apps) {
      apps++;
      if (a.trialEnd) {
        trials++;
        dates.push({ id, label, item: a.name, date: a.trialEnd, event: "Fim do teste" });
        continue;
      }
      if (a.price) add(a.price);
      if (a.usage) usage++;
      if (a.renews) dates.push({ id, label, item: a.name, date: a.renews, event: "Renovação" });
    }
  }
  const order = Object.keys(cadence);
  return { apps, trials, usage, synced,
    totals: [...totals.values()].sort((a, b) => order.indexOf(a.interval) - order.indexOf(b.interval) || a.currency.localeCompare(b.currency)),
    dates: dates.sort((a, b) => a.date.localeCompare(b.date) || a.label.localeCompare(b.label)) };
}
