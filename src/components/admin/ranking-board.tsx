"use client";

import { Fragment, useState, useSyncExternalStore, useTransition, type CSSProperties } from "react";
import { useRouter } from "next/navigation";
import { ArrowDown, ArrowUp, ChevronDown, Eye, EyeOff, Info, RefreshCw, Search, ShieldCheck, Trophy, X } from "lucide-react";
import { periods, type Figures, type Period, type RankedAccount, type Ranking } from "@/lib/admin/ranking";
import { privateFigures, subscribePrivateFigures } from "@/lib/appearance";
import { Podium } from "./podium";
import s from "./ranking.module.css";

const eur = new Intl.NumberFormat("pt-PT", { currency: "EUR", style: "currency", minimumFractionDigits: 2 });
const rate = new Intl.NumberFormat("pt-PT", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const percent = new Intl.NumberFormat("pt-PT", { style: "percent", maximumFractionDigits: 1, minimumFractionDigits: 1 });
const time = new Intl.DateTimeFormat("pt-PT", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Lisbon" });
const shortDate = (date: string) => date.slice(8,10)+"/"+date.slice(5,7);
const folded = (value: string) => value.toLocaleLowerCase("pt").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const fields = [["revenue", "Faturação"], ["profit", "Lucro"], ["spend", "Publicidade"], ["roas", "ROAS"], ["margin", "Margem"], ["orders", "Encomendas"]] as const;
type Metric = typeof fields[number][0];
const placeholder = "••••";
const privacyKey = "revflow-admin-hidden";
function readMask() {
  try { return sessionStorage.getItem(privacyKey) === "on"; } catch { return false; }
}
function display(key: Metric, value: number | null, hidden: boolean) {
  if (value == null) return "—";
  if (key === "orders") return value.toLocaleString("pt-PT");
  if (hidden) return placeholder;
  if (key === "margin") return percent.format(value);
  if (key === "roas") return rate.format(value)+"×";
  return eur.format(value);
}
function Numbers({ values, personal, hidden, peak }: {
  values: Figures; personal?: Figures | null; hidden: boolean; peak?: number;
}) {
  return <>{fields.map(([key, label]) => <td key={key} data-value={key} data-label={label}
    data-tone={key === "profit" && !hidden && values.profit ? (values.profit > 0 ? "gain" : "loss") : undefined}>
    <span>{display(key, values[key], hidden)}</span>
    {personal && (key === "revenue" || key === "profit") && <small className={s.personal}>
      <span>Pessoal</span> {display(key, personal[key], hidden)}
    </small>}
    {key === "revenue" && !!peak && !personal && !hidden && values.revenue > 0 && <span className={s.track} aria-hidden="true">
      <i style={{ width: (100*values.revenue / peak)+"%" }}/></span>}
  </td>)}</>;
}

function Details({ account }: { account: RankedAccount }) {
  const hints = [account.estimates && "Há custos de fornecedor ou pagamento estimados.",
    account.pendingAds && "O gasto de Google inclui uma estimativa.",
    account.fallback && "Algumas lojas usam vendas importadas na RevFlow porque a Shopify não respondeu ao pedido de totais."].filter(Boolean).join(" ");
  return <tr className={s.detailNote}><td colSpan={8}>
    Os valores em destaque são os totais das lojas. «Pessoal» indica a parte desta conta, com os acertos da participação. {hints}
  </td></tr>;
}

export function RankingView({ data, busy, onPeriod, onRefresh }: {
  data: Ranking; busy: boolean; onPeriod: (period: Period) => void; onRefresh: () => void;
}) {
  const [sort, setSort] = useState<{ key: Metric; asc: boolean }>({ key: "revenue", asc: false });
  const [search, setSearch] = useState("");
  const [opened, setOpened] = useState<number | null>(null);
  const [masked, setMasked] = useState(readMask);
  const privacy = useSyncExternalStore(subscribePrivateFigures, privateFigures, () => true);
  const hidden = masked || privacy;
  const toggleMask = () => {
    try { sessionStorage.setItem(privacyKey, masked ? "off" : "on"); } catch { /* Keep this view private even without storage. */ }
    setMasked(!masked);
  };
  const money = (value: number) => hidden ? placeholder : eur.format(value);
  const { accounts } = data;
  const reportable = accounts.filter(row => row.figures);
  const total = (key: "revenue" | "profit" | "spend") => data.totals[key];
  const hasFailure = accounts.some(row => row.status === "failed");
  const filtered = accounts.filter(row => folded(row.name).includes(folded(search.trim()))).sort((a, b) => {
    const x = a.figures?.[sort.key], y = b.figures?.[sort.key];
    if (x == null || y == null) return x == null ? y == null ? a.position - b.position : 1 : -1;
    return (sort.asc ? x-y : y-x) || a.position - b.position;
  });
  const pick = (row: RankedAccount) => {
    setSearch(""); setOpened(row.position);
    requestAnimationFrame(() => {
      const target = document.getElementById("account-"+row.position);
      target?.focus({ preventScroll: true });
      target?.scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
    });
  };
  return <main className={s.board} aria-busy={busy}>
    <div className={s.tools}>
      <div>
        <span className={s.kicker}><ShieldCheck size={14} /> Administração</span>
        <h1>Faturação por conta</h1>
        <p className={s.scope}>100% da faturação e do lucro de todas as lojas</p>
      </div>
      <div className={s.controls}>
        <div className={s.periods} role="group" aria-label="Período">
          {periods.map(([p, label]) => <button key={p} type="button" aria-pressed={p === data.period}
            disabled={busy} onClick={() => p !== data.period && onPeriod(p)}>{label}</button>)}
        </div>
        <button type="button" className={s.icon} onClick={onRefresh} disabled={busy} aria-label="Atualizar classificação">
          <RefreshCw size={16} className={busy ? s.spin : undefined}/>
        </button>
        <button type="button" className={s.icon} disabled={privacy} aria-pressed={hidden} onClick={toggleMask}
          aria-label={privacy ? "Privacidade ativa nas definições" : hidden ? "Mostrar valores" : "Ocultar valores"}>
          {hidden ? <EyeOff size={17}/> : <Eye size={17}/>}
        </button>
      </div>
    </div>
    <div className={s.hero}>
      <Podium accounts={accounts} hidden={hidden} format={money} onPick={pick}/>
      <dl className={s.totals} aria-label="Totais sem duplicar lojas partilhadas">
        {([["revenue", "Faturação geral"], ["profit", "Lucro geral estimado"], ["spend", "Gasto em anúncios"]] as const).map(([field, label]) =>
          <div key={field}><dt>{label}</dt><dd data-tone={field === "profit" && reportable.length && !hidden && total(field) ? total(field)>0?"gain":"loss":undefined}>{reportable.length ? money(total(field)) : "—"}</dd></div>)}
        <div><dt>Contas com vendas</dt><dd>{reportable.length ? reportable.filter(row => row.figures!.orders > 0).length : "—"}<small> / {accounts.length}</small></dd></div>
      </dl>
    </div>
    {hasFailure && <p role="status" className={s.warning}>Totais parciais. As contas indisponíveis ficaram fora do pódio e dos totais.</p>}
    <section className={s.panel} aria-labelledby="accounts-title">
      <div className={s.tableTop}>
        <div><h2 id="accounts-title">Todas as contas <span>{accounts.length}</span></h2>
          <p>{shortDate(data.from)}{data.from !== data.to && " a "+shortDate(data.to)}{ "  /  " }{busy ? "A atualizar…" : "Consultado às "+time.format(new Date(data.checkedAt))+" em Lisboa"}</p></div>
        <div className={s.search}><Search size={15}/><input aria-label="Pesquisar conta" value={search} onChange={e => setSearch(e.target.value)} placeholder="Pesquisar conta"/>
          {search && <button type="button" aria-label="Limpar pesquisa" onClick={() => setSearch("")}><X size={15}/></button>}
        </div>
      </div>
      <div className={s.mobileSort}><label htmlFor="ranking-sort">Ordenar por</label>
        <select id="ranking-sort" value={sort.key} onChange={e=>setSort({key:e.target.value as Metric,asc:false})}>
          {fields.map(([key,label])=><option key={key} value={key}>{label}</option>)}
        </select>
        <button type="button" aria-label={sort.asc ? "Ordenar do maior para o menor" : "Ordenar do menor para o maior"}
          onClick={()=>setSort({...sort,asc:!sort.asc})}>{sort.asc ? <ArrowUp size={15}/> : <ArrowDown size={15}/>}</button>
      </div>
      <div className={s.scroll} tabIndex={0} role="region" aria-label="Resultados por conta">
        <table>
          <thead><tr><th scope="col">#</th><th scope="col">Conta</th>
            {fields.map(([key,label]) => <th key={key} scope="col" aria-sort={sort.key===key ? sort.asc ? "ascending":"descending":"none"}>
              <button type="button" onClick={()=>setSort({key,asc:sort.key===key&&!sort.asc})}>{label}
                {sort.key===key && (sort.asc?<ArrowUp size={13}/>:<ArrowDown size={13}/>)}</button>
            </th>)}
          </tr></thead>
          <tbody>{filtered.map(row => {
            const expanded = opened===row.position;
            return <Fragment key={row.position}>
              <tr className={s.entry} data-place={row.place} data-expanded={expanded} style={{ "--delay": Math.min(row.position,10)*45+"ms" } as CSSProperties}>
                <td>{row.place && row.place <= 3 ? <span className={s.badge}>{row.place}</span> : row.place ?? "—"}</td>
                <th scope="row"><button id={"account-"+row.position} disabled={!row.stores.length} type="button"
                  aria-expanded={row.stores.length ? expanded : undefined} onClick={()=>setOpened(expanded?null:row.position)}>
                  <span className={s.avatar} aria-hidden="true">{row.name.slice(0,1).toLocaleUpperCase("pt")}</span>
                  <span className={s.identity}><b>{row.name}</b>{row.figures && <small>{row.stores.length} {row.stores.length===1?"loja":"lojas"}</small>}</span>
                  {row.stores.length > 0 && <ChevronDown size={14}/>}
                </button></th>
                {row.figures ? <Numbers values={row.figures} personal={expanded ? row.personal : null} hidden={hidden} peak={accounts[0]?.figures?.revenue}/> :
                  <td colSpan={6} className={s.noData}>{row.status==="empty"?"Sem lojas ligadas":row.status==="inactive"?"Sem movimento neste período":"Dados indisponíveis"}</td>}
              </tr>
              {expanded && row.stores.map((store, i) => <tr key={i} className={s.storeRow}>
                <td/><th scope="row">{store.name}<small>{store.share}% da receita / {store.ads}% dos anúncios</small></th>
                <Numbers values={store} personal={store.personal} hidden={hidden}/>
              </tr>)}
              {expanded && <Details account={row}/>}
            </Fragment>;
          })}
          {!filtered.length && <tr><td className={s.noMatch} colSpan={8}>{search ? "Nenhuma conta corresponde à pesquisa." : "Sem contas registadas."}</td></tr>}
          </tbody>
        </table>
      </div>
      <div className={s.footer}><Info size={15}/><p>Contam todas as lojas, como na Dashboard. As que não têm movimento no período nem vendas nas últimas 72 horas não aparecem na lista. Cada loja conta a 100% na classificação das contas e uma única vez nos totais gerais. Abre a seta para ver a parte pessoal. O lucro pode incluir custos estimados.</p></div>
    </section>
  </main>;
}

export function RankingBoard({ data }: { data: Ranking }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  return <RankingView key={data.checkedAt} data={data} busy={busy} onRefresh={()=>start(()=>router.refresh())}
    onPeriod={period=>start(()=>router.replace("/admin?period="+period, { scroll:false }))}/>;
}
export function RankingLoading() {
  return <main className={s.board}><div className={s.message} role="status"><Trophy size={34}/><p>A calcular a classificação…</p></div></main>;
}
export function RankingError() {
  const router = useRouter();
  return <main className={s.board}><div className={s.message} role="alert"><p>Não foi possível carregar a classificação.</p>
    <button type="button" onClick={()=>router.refresh()}>Tentar novamente</button></div></main>;
}
