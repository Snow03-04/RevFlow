"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  Loader2,
  RefreshCw,
  ExternalLink,
  CheckCircle2,
  AlertCircle,
  Wallet,
  Save,
  Table2,
} from "lucide-react";
import {
  saveSupplierSheetUrl,
  applySupplierCosts,
  refreshSupplierCosts,
  getSheetTabs,
  type SupplierData,
  type SupplierActionResult,
  type SheetTab,
} from "@/lib/supplier/actions";
import { RangeCalculator } from "@/components/supplier/range-calculator";
import { SheetDiff } from "@/components/supplier/sheet-diff";
import { parseSheetRef, withSupplierTab } from "@/lib/supplier/reference";
import { formatCurrency } from "@/lib/utils";

export function SupplierPanel({ data }: { data: SupplierData | null }) {
  const router = useRouter();
  const currency = data?.currency ?? "EUR";
  const [url, setUrl] = useState(data?.url ?? "");
  const [saving, startSave] = useTransition();
  const [applying, startApply] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [applied, setApplied] = useState<SupplierActionResult | null>(null);
  const [storeId, setStoreId] = useState(data?.storeId ?? "");
  const [comparisonVersion, setComparisonVersion] = useState(0);
  const [tabs, setTabs] = useState<SheetTab[]>([]);
  const [loadingTabs, startTabs] = useTransition();

  const savedSelection = url.trim() === (data?.url ?? "") && storeId === (data?.storeId ?? "");
  const hasCosts = savedSelection && !!data?.url && (data.paidCount > 0 || data.unpaidCount > 0 || !!data.outOfStockCount);
  const total = (data?.paidTotal ?? 0) + (data?.unpaidTotal ?? 0);
  const gid = parseSheetRef(url)?.gid ?? "";

  function loadTabs() {
    setError(null);
    setMsg(null);
    startTabs(async () => {
      const t = await getSheetTabs(url);
      setTabs(t);
      if (t.length === 0)
        setError(
          "Não consegui listar os separadores. Confirma a partilha do link, ou cola o link já com o separador aberto (gid no Google ou sheet no Feishu).",
        );
    });
  }

  function save() {
    setError(null);
    setMsg(null);
    startSave(async () => {
      try {
        const r = await finishRefresh(await saveSupplierSheetUrl(url, storeId));
        if (!r.ok) setError(r.error ?? "Falhou a gravar.");
        else {
          setMsg(url.trim() ? "Sheet ligada. Custos atualizados e sincronização automática ativa." : "Ligação removida.");
          setComparisonVersion((v) => v + 1);
          router.replace(`/supplier?store=${storeId}`);
          router.refresh();
        }
      } catch { setError("A atualização foi interrompida. Os custos guardados foram mantidos; tenta aplicar novamente."); }
    });
  }

  function apply() {
    setError(null);
    setApplied(null);
    startApply(async () => {
      try {
        const r = await finishRefresh(await applySupplierCosts(storeId));
        if (!r.ok) setError(r.error ?? "Falhou a aplicar.");
        else {
          setApplied(r);
          setComparisonVersion((v) => v + 1);
          router.refresh();
        }
      } catch { setError("A atualização foi interrompida. Os custos guardados foram mantidos; tenta aplicar novamente."); }
    });
  }

  async function finishRefresh(result: SupplierActionResult): Promise<SupplierActionResult> {
    if (!result.ok || !result.refreshPlan) return result;
    for (const month of result.refreshPlan.months) for (const phase of ["metrics","pnl","roas"] as const) {
      const next=await refreshSupplierCosts(result.refreshPlan,phase,month);
      if(!next.ok) return next;
    }
    const done=await refreshSupplierCosts(result.refreshPlan,"finish");
    return done.ok ? result : done;
  }

  return (
    <div className="space-y-6">
      {!!data?.connections.length && <div className="space-y-3 rounded-xl border border-border bg-card p-5">
        <h2 className="font-medium">Separadores associados</h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {data.connections.map((connection) => <Link key={connection.storeId}
            href={`/supplier?store=${connection.storeId}`}
            className={`rounded-lg border p-3 text-sm transition-colors hover:border-primary/50 ${data.storeId === connection.storeId ? "border-primary/40 bg-primary/5" : "border-border"}`}>
            <p className="font-medium">{connection.storeName}</p>
            <p className="mt-1 text-xs text-muted-foreground">{connection.tabName}</p>
          </Link>)}
        </div>
      </div>}
      {/* Sheet link */}
      <div className="space-y-3 rounded-xl border border-border bg-card p-5">
        <label className="text-sm font-medium">Link da sheet do fornecedor</label>
        <p className="text-xs text-muted-foreground">
          Google Sheets ou Feishu: partilha a sheet como <b>Qualquer pessoa com o link → Visualizador</b>
          . Colunas: <code>order</code>, <code>cost</code>, <code>states</code>{" "}
          (vazio = por pagar). Sem linha de cabeçalho, assume-se essa mesma
          ordem: encomenda, custo, estado.
        </p>
        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            value={url}
            disabled={loadingTabs || saving}
            onChange={(e) => { setUrl(e.target.value); setTabs([]); }}
            placeholder="Link de Google Sheets ou Feishu Sheets"
            className="flex-1 rounded-lg border border-border bg-background px-3 py-2 text-sm outline-none focus:border-primary/50"
          />
          <button
            onClick={loadTabs}
            disabled={loadingTabs || !url.trim()}
            className="inline-flex items-center justify-center gap-2 rounded-lg border border-border px-4 py-2 text-sm font-medium transition-colors hover:bg-accent disabled:opacity-50"
          >
            {loadingTabs ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Table2 className="h-4 w-4" />
            )}
            Ver separadores
          </button>
          <button
            onClick={save}
            disabled={saving || loadingTabs || (!!url.trim() && (!storeId || (tabs.length > 0 && !tabs.some(tab => tab.gid === gid))))}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-50"
          >
            {saving ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Save className="h-4 w-4" />
            )}
            Guardar
          </button>
        </div>

        {tabs.length > 0 && (
          <div className="space-y-1.5">
            <label
              htmlFor="supplier-tab"
              className="text-xs font-medium text-muted-foreground"
            >
              Separador a ler
            </label>
            <select
              id="supplier-tab"
              value={tabs.some(tab => tab.gid === gid) ? gid : ""}
              onChange={(e) => setUrl(withSupplierTab(url, e.target.value))}
              className="block w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
            >
              <option value="" disabled>Seleciona um separador</option>
              {tabs.map((t) => (
                <option key={t.gid} value={t.gid}>
                  {t.name}
                </option>
              ))}
            </select>
            <p className="text-[11px] text-muted-foreground">
              Escolhe o separador e a loja em baixo. Clica em <b>Guardar</b>
              para aplicar os custos e ativar a sincronização.
            </p>
          </div>
        )}
        {data?.url && (
          <a
            href={data.url}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 text-xs text-primary hover:underline"
          >
            <ExternalLink className="h-3.5 w-3.5" /> Abrir a sheet guardada
          </a>
        )}
        {msg && <p className="text-xs text-emerald-500">{msg}</p>}
        {!savedSelection && <p className="text-xs text-muted-foreground">Ligação ainda não guardada. Seleciona o separador e a loja antes de guardar e aplicar os custos.</p>}
        {(error || (savedSelection && data?.error)) && (
          <p className="flex items-start gap-1.5 text-xs text-rose-500">
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />{" "}
            {error || data?.error}
          </p>
        )}
      </div>

      <div className="space-y-2 rounded-xl border border-border bg-card p-5">
        <label htmlFor="supplier-store" className="text-sm font-medium">
          Loja deste separador
        </label>
        <select
          id="supplier-store"
          value={storeId}
          onChange={(e) => setStoreId(e.target.value)}
          className="block w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
        >
          <option value="">Seleciona a loja</option>
          {data?.stores.map((s) => (
            <option key={s.id} value={s.id}>
              {s.label}
            </option>
          ))}
        </select>
        <p className="text-xs text-muted-foreground">
          O custo exato da sheet tem prioridade por encomenda, paga ou por
          pagar. As encomendas sem custo na sheet usam os custos configurados.
          {savedSelection && (data?.mixedCurrencies
            ? ` Cada encomenda mantém a moeda indicada na sheet; os totais são apresentados em ${currency}.`
            : ` Os valores da sheet estão em ${currency}.`)}
        </p>
        {savedSelection && !!data?.ignoredSummaryCount && <p className="text-xs text-muted-foreground">
          {data.ignoredSummaryCount} linhas de total ignoradas. Os totais a pagar resumem os custos das encomendas e não são somados novamente.
        </p>}
        <p className="text-xs text-muted-foreground">
          {savedSelection && data?.autoSync ? "Sincronização automática ativa: a sheet é atualizada com cada sincronização da loja." : "Guarda a ligação com a loja selecionada para ativar a sincronização automática."}
          {savedSelection && data?.pendingRefresh && " Há um recálculo pendente; a próxima sincronização volta a tentar."}
        </p>
        {savedSelection && !!data?.unpricedCount && <p className="text-xs text-amber-500">
          {data.unpricedCount} encomendas na sheet ainda sem preço.
          {!!data.outOfStockCount && <> {data.outOfStockCount} com “out of stock”: estimativa de 30% do valor vendido.</>}
          {data.unpricedCount > (data.outOfStockCount ?? 0) && <> Nas restantes, o RevFlow estima pelo histórico do produto, quantidade e combinações já cotadas. Sem histórico suficiente, usa os custos configurados.</>}
        </p>}
      </div>

      {hasCosts && data && (
        <>
          {data.mixedCurrencies && <p className="text-xs text-muted-foreground">
            A sheet tem várias moedas. Os totais e intervalos são convertidos para {currency}; cada encomenda mantém a moeda original.
          </p>}
          {/* Totals */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-5">
              <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                Pago
              </p>
              <p className="mt-2 text-2xl font-semibold tabular-nums text-emerald-500">
                {formatCurrency(data.paidTotal, currency)}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {data.paidCount} encomendas
              </p>
            </div>
            <div className="rounded-xl border border-rose-500/30 bg-rose-500/5 p-5">
              <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                Por pagar
              </p>
              <p className="mt-2 text-2xl font-semibold tabular-nums text-rose-500">
                {formatCurrency(data.unpaidTotal, currency)}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {data.unpaidCount} encomendas
              </p>
            </div>
            <div className="rounded-xl border border-border bg-card p-5">
              <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                Total custo fornecedor
              </p>
              <p className="mt-2 text-2xl font-semibold tabular-nums">
                {formatCurrency(total, currency)}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {data.paidCount + data.unpaidCount} encomendas
              </p>
            </div>
          </div>

          {/* What the sheet says vs what was applied */}
          <SheetDiff
            key={`${storeId}:${comparisonVersion}:${data.url}`}
            currency={currency}
            storeId={storeId}
          />

          {/* COGS spent between two order numbers */}
          <RangeCalculator orders={data.orders} currency={currency} />

          {/* Apply to COGS */}
          <div className="space-y-3 rounded-xl border border-border bg-card p-5">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-sm font-medium">
                  Atualizar COGS a partir da sheet
                </p>
                <p className="text-xs text-muted-foreground">
                  Aplica o custo exato por encomenda e atualiza os COGS no
                  dashboard, produtos, P&L e ROAS. Aprende preços por unidade,
                  quantidade e combinações de produtos. Usa os descontos já
                  observados em encomendas equivalentes como estimativa, sem
                  assumir o mesmo desconto para produtos novos. Uma redução
                  isolada no preço de um conjunto precisa de outra cotação
                  igual antes de baixar as estimativas seguintes. O custo exato de cada
                  encomenda substitui sempre a estimativa, mesmo por pagar.
                </p>
              </div>
              <button
                onClick={apply}
                disabled={applying || !storeId || !!data.error}
                className="inline-flex items-center justify-center gap-2 rounded-lg border border-primary/40 bg-primary/10 px-4 py-2 text-sm font-medium text-primary transition-colors hover:bg-primary/20 disabled:opacity-50"
              >
                {applying ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <RefreshCw className="h-4 w-4" />
                )}
                Aplicar custos
              </button>
            </div>

            {applied?.ok && (
              <div className="space-y-2 rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3">
                <p className="flex items-center gap-1.5 text-sm text-emerald-500">
                  <CheckCircle2 className="h-4 w-4" />
                  {applied.productsUpdated} produtos atualizados ·{" "}
                  {applied.matchedOrders} encomendas cruzadas
                </p>
                {!!applied.unknownOrders && (
                  <p className="text-xs text-amber-500">
                    {applied.unknownOrders} encomendas da sheet não foram
                    encontradas na loja. Confirma o separador e a sincronização
                    das encomendas.
                  </p>
                )}
                {applied.priceTiers && applied.priceTiers.length > 0 && (
                  <div className="text-xs text-muted-foreground">
                    <span className="font-medium text-foreground">
                      Preço por par detetado:
                    </span>{" "}
                    {applied.priceTiers
                      .map(
                        (t) =>
                          `${formatCurrency(t.cost, currency)} desde ${
                            t.from === "2000-01-01" ? "sempre" : t.from
                          }`,
                      )
                      .join("  ·  ")}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Unpaid orders */}
          {data.unpaidOrders.length > 0 && (
            <div className="rounded-xl border border-border bg-card p-5">
              <p className="mb-3 flex items-center gap-2 text-sm font-medium">
                <Wallet className="h-4 w-4 text-rose-500" /> Encomendas por
                pagar
                <span className="text-muted-foreground">
                  ({data.unpaidOrders.length})
                </span>
              </p>
              <div className="max-h-80 overflow-y-auto scrollbar-thin">
                <ul className="divide-y divide-border/60">
                  {data.unpaidOrders.map((o) => (
                    <li
                      key={o.order}
                      className="flex items-center justify-between py-2 text-sm"
                    >
                      <span className="text-muted-foreground">#{o.order}</span>
                      <span className="font-medium tabular-nums">
                        {formatCurrency(o.cost, o.currency ?? currency)}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
