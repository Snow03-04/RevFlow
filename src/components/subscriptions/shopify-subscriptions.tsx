"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowUpRight, CalendarDays, ChevronDown, ChevronRight, Clock3, Layers3, NotebookPen, Search, Store, X } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { cadence, domainSchema, subscriptionSummary, type AppCharge, type BillingStore, type Charge } from "@/lib/subscriptions/shopify";
import styles from "./shopify-subscriptions.module.css";

type Props = { stores: BillingStore[]; selected?: string; readError: boolean; timezone: string };
type Dates = ReturnType<typeof subscriptionSummary>["dates"];
const months = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
function when(value: string, year = true) {
  const [y, m, d] = value.split("-");
  return `${d} ${months[Number(m) - 1]}${year ? " " + y : ""}`;
}
function recorded(at: string, zone: string) {
  const fields = new Intl.DateTimeFormat("pt-PT", {
    day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: zone,
  }).formatToParts(new Date(at));
  const parts = Object.fromEntries(fields.map(f => [f.type, f.value]));
  return `${parts.day} ${months[Number(parts.month) - 1]}, ${parts.hour}:${parts.minute}`;
}
const normalize = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const count = (n: number, singular: string, plural: string) => `${n} ${n === 1 ? singular : plural}`;

function Price({ value }: { value: Charge }) {
  const number = value.amount.toLocaleString("pt-PT", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return <span className={styles.price}>{number} {value.currency === "EUR" ? "€" : value.currency}<small> / {cadence[value.interval]}</small></span>;
}

function Schedule({ dates }: { dates: Dates }) {
  return <ol className={styles.dates}>{dates.map(({ id, date, label, event, item }) =>
    <li key={[id, date, event, item].join("-")}>
      <time dateTime={date} title={when(date)}>{when(date, false)}</time>
      <span><b>{label}</b><small>{event} · {item}</small></span>
    </li>)}</ol>;
}

function AppRow({ app }: { app: AppCharge }) {
  return <li className={styles.app}>
    <div><b>{app.name}</b>
      {app.trialEnd ? <small>Em teste até {when(app.trialEnd)}</small>
        : app.renews && <small>Renova a {when(app.renews)}</small>}</div>
    <div className={styles.appPrice}>
      {app.trialEnd && <small>Após o teste</small>}
      {app.price && <Price value={app.price} />}
      {app.usage && <span>{app.price ? "+ utilização" : "Por utilização"}</span>}
      {!app.price && !app.usage && <span>Preço por confirmar</span>}
    </div>
  </li>;
}

const statusText = {
  synced: "Atualizada", pending: "Preços por sincronizar", unavailable: "Sem ligação",
  changed: "Plano alterado", stale: "Leitura desatualizada",
};

function StoreRow({ store, timezone, expanded }: { store: BillingStore; timezone: string; expanded: boolean }) {
  const { label, planName, status, details, domain, syncedAt } = store;
  const current = status === "synced" && details;
  const handle = domainSchema.safeParse(domain).success && domain.split(".")[0];
  const initials = label.split(/\s+/).slice(0, 2).map(p => p[0]).join("").toUpperCase();
  const fixed = details?.apps.filter(a => a.price && !a.trialEnd).length ?? 0;
  const next = current && subscriptionSummary([store]).dates[0];
  const zone = syncedAt && recorded(syncedAt, timezone);
  return <details className={styles.store} open={expanded || undefined}>
    <summary className={styles.row}>
      <div className={styles.name}>
        <span aria-hidden className={styles.avatar}>{initials}</span>
        <div><b>{label}</b><small>{domain}</small></div>
      </div>
      <div className={styles.plan}>
        <b>{planName || "Plano por confirmar"}</b>
        {current ? <Price value={current.plan.price} /> : <small className={styles.warning}>{statusText[status]}</small>}
      </div>
      <div className={styles.apps}>
        {current ? <><b>{count(current.apps.length, "app", "apps")}</b>
          <small>{fixed > 0
            ? `${fixed} com preço fixo`
            : current.apps.length ? (current.apps.every(a => a.trialEnd) ? "Em teste" : "Sem custo fixo") : "Sem subscrições"}</small></>
          : <small>Por confirmar</small>}
      </div>
      <div className={styles.next}>
        {next ? <><b>{when(next.date)}</b><small>{next.event}</small></> : <small>{current ? "Sem data indicada" : "—"}</small>}
      </div>
      <ChevronDown className={styles.chevron} size={16} aria-hidden />
    </summary>
    <div className={styles.details}>
      {!current && <p className={styles.warning}>{details ? "Última leitura, excluída dos totais." : "A Shopify ainda não confirmou os preços e as apps desta loja no RevFlow."}</p>}
      {details && <>
        <div className={styles.detailHead}><span>Plano Shopify · {details.plan.name}</span>
          <span>{details.plan.promoEnd && <>Promoção até {when(details.plan.promoEnd)} · </>}<Price value={details.plan.price} /></span>
        </div>
        {!!details.apps.length && <ul>{details.apps.map(app => <AppRow app={app} key={app.name} />)}</ul>}
      </>}
      <footer>{zone && <span>Leitura de {zone}</span>}
        {handle && <div>
          <a target="_blank" rel="noopener noreferrer" href={`https://admin.shopify.com/store/${handle}/settings/plan`}>Plano <ArrowUpRight size={13} /></a>
          <a target="_blank" rel="noopener noreferrer" href={`https://admin.shopify.com/store/${handle}/settings/plan/subscriptions`}>Apps na Shopify <ArrowUpRight size={13} /></a>
        </div>}
      </footer>
    </div>
  </details>;
}

export function ShopifySubscriptions({ stores, selected, readError, timezone }: Props) {
  const [query, setQuery] = useState("");
  const [panel, setPanel] = useState<"all" | "trials" | "promos">("all");
  const { totals, apps, trials, usage, synced, dates } = subscriptionSummary(stores);
  const updated = stores.filter(s => s.status === "synced").map(s => s.syncedAt!).sort()[0];
  const filtered = stores.filter(s => {
    const items = s.details?.apps || [];
    if (panel === "trials" && !(s.status === "synced" && items.some(a => a.trialEnd))) return false;
    if (panel === "promos" && !(s.status === "synced" && s.details?.plan.promoEnd)) return false;
    return normalize([s.label, s.domain, s.planName, ...items.map(a => a.name)].join(" ")).includes(normalize(query.trim()));
  });
  const manual = selected ? `/subscriptions?view=manual&store=${encodeURIComponent(selected)}` : "/subscriptions?view=manual";
  const complete = synced === stores.length;
  return <div className={styles.page}>
    <header className={styles.header}>
      <div><span className={styles.eyebrow}><span aria-hidden className={styles.logo} /> Shopify</span>
        <h1>Subscrições</h1></div>
      <div className={styles.actions}>
        {updated && <span title={timezone}><i />{complete ? "Atualizado" : "Leitura parcial"} · {recorded(updated, timezone)}</span>}
        <Link href={manual}><NotebookPen size={14} />Registos manuais</Link>
      </div>
    </header>
    {!stores.length ? <section className={styles.empty}>
      <Store size={26} /><h2>{selected ? "Esta loja não está ligada" : "Liga a tua primeira loja"}</h2>
      <p>Os planos das lojas ligadas à Shopify aparecem aqui automaticamente.</p>
      <Link href={selected ? "/subscriptions" : "/connections"}>{selected ? "Todas as lojas" : "Ligar Shopify"} →</Link>
    </section> : <>
      {!complete && <p className={styles.notice} role="status">{readError ? "Não foi possível consultar os preços guardados." :
        `Preços confirmados em ${synced} de ${stores.length} lojas.`} Só as leituras atualizadas entram nos totais. Abre uma loja para consultar o plano e as apps na Shopify.</p>}
      <section className={styles.overview} aria-label="Resumo das subscrições Shopify">
        <div className={styles.cost}>
          <div className={styles.caption}><Layers3 size={16} />{complete ? "Custos fixos" : "Custos fixos confirmados"}</div>
          <div className={styles.amounts}>{totals.length ? totals.map(t => <Price key={t.currency+t.interval} value={t} />) : <strong>Por confirmar</strong>}</div>
          <p>Valores na moeda original. As cobranças por utilização ficam de fora.</p>
          <div className={styles.stats}>
            <div><b>{stores.length}</b><small>Lojas ligadas</small></div>
            <div><b>{synced ? apps : "—"}</b><small>Apps</small></div>
            <div><b>{synced ? usage : "—"}</b><small>Por utilização</small></div>
            <div><b>{synced ? trials : "—"}</b><small>Em teste</small></div>
          </div>
        </div>
        <div className={styles.upcoming}>
          <div className={styles.caption}><CalendarDays size={16} />Próximas datas
            {dates.length > 3 && <Dialog><DialogTrigger asChild><button>Ver todas <ChevronRight size={13} /></button></DialogTrigger>
              <DialogContent className="w-[calc(100%-2rem)] max-h-[85dvh] overflow-y-auto">
                <DialogHeader><DialogTitle>Próximas datas</DialogTitle>
                  <DialogDescription>Renovações e fins de promoções ou testes indicados pela Shopify.</DialogDescription></DialogHeader>
                <Schedule dates={dates} />
              </DialogContent></Dialog>}
          </div>
          {dates.length ? <Schedule dates={dates.slice(0,3)} /> : <p className={styles.noDates}><Clock3 size={20} />Sem datas confirmadas pela Shopify.</p>}
        </div>
      </section>
      <section aria-label="Subscrições por loja">
        <div className={styles.tools}>
          <div className={styles.filters}>
            {([["all", "Todas"], ["promos", "Em promoção"], ["trials", "Apps em teste"]] as const).map(([id, name]) =>
              <button key={id} aria-pressed={panel === id} onClick={() => setPanel(id)}>{name}</button>)}
          </div>
          <label className={styles.search}><Search size={15} />
            <input aria-label="Pesquisar loja, plano ou app" placeholder="Pesquisar loja, plano ou app" value={query} onChange={e => setQuery(e.target.value)} />
            {query && <button aria-label="Limpar pesquisa" onClick={() => setQuery("")}><X size={14} /></button>}
          </label>
        </div>
        <div className={styles.table}>
          <div className={styles.row + " " + styles.legend}><span>Loja</span><span>Plano Shopify</span><span>Apps</span><span>Próxima data</span></div>
          {filtered.map(s => <StoreRow key={s.id} store={s} timezone={timezone} expanded={!!selected || !!query.trim() || panel === "trials"} />)}
          {!filtered.length && <div className={styles.empty}><h2>Sem lojas neste filtro</h2>
            <button onClick={() => { setPanel("all"); setQuery(""); }}>Limpar filtros</button></div>}
        </div>
      </section>
    </>}
  </div>;
}
