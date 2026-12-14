"use client";

import { useState, useTransition } from "react";
import { Check, LockKeyhole, Search, ShieldCheck, X } from "lucide-react";
import { findPlan } from "@/lib/billing/plans";
import base from "./ranking.module.css";
import s from "./members.module.css";

export type Member = {
  id: string;
  name: string | null;
  email: string | null;
  role: string;
  complimentary: boolean;
  status: string;
  plan: string | null;
  paid_until: string | null;
  cancel_at_period_end: boolean;
};

const filters = [
  ["all", "Todas as contas"], ["paid", "Subscrições ativas"],
  ["included", "Acesso incluído"], ["inactive", "Sem acesso"], ["admin", "Administradores"],
] as const;
type Filter = typeof filters[number][0];
const normalize = (value: string) => value.toLocaleLowerCase("pt").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const date = new Intl.DateTimeFormat("pt-PT", { timeZone: "Europe/Lisbon" });

export function memberFlags(member: Member, now: number) {
  const admin = member.role === "admin";
  const paid = member.status === "active" && !!member.paid_until && Date.parse(member.paid_until) > now;
  const included = !admin && member.complimentary;
  return { all: true, admin, paid, included, inactive: !admin && !paid && !included };
}

export function Members({ members, checkedAt, updateAction }: {
  members: Member[];
  checkedAt: number;
  updateAction: (data: FormData) => Promise<void>;
}) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [editing, setEditing] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const [feedback, setFeedback] = useState<{ ok: boolean; message: string } | null>(null);
  const items = members.map(member => ({ member, flags: memberFlags(member, checkedAt) }));
  const search = normalize(query.trim());
  const shown = items.filter(({ member, flags }) =>
    flags[filter] && normalize([member.name, member.email].join(" ")).includes(search));
  const select = (value: Filter) => {
    setFilter(value);
    setEditing(null);
  };
  const submit = (member: Member) => {
    if (busy || editing !== member.id || member.role === "admin") return;
    const form = new FormData();
    form.set("target", member.id);
    form.set("action", member.complimentary ? "revoke_access" : "grant_access");
    start(async () => {
      try {
        await updateAction(form);
        setFeedback({ ok: true, message: (member.complimentary ? "Acesso incluído retirado de " : "Acesso incluído atribuído a ") +
          (member.email || member.name || "esta conta") + "." });
      } catch {
        setFeedback({ ok: false, message: "Não foi possível confirmar a alteração. Atualiza a página e verifica o acesso da conta." });
      } finally {
        setEditing(null);
      }
    });
  };
  return <>
    <div className={base.tools}>
      <div>
        <span className={base.kicker}><ShieldCheck size={14}/> Administração</span>
        <h1>Gestão de utilizadores</h1>
      </div>
      <div className={base.search}>
        <Search size={16}/>
        <input aria-label="Pesquisar por nome ou email" placeholder="Nome ou email" value={query} disabled={busy}
          onChange={event => { setQuery(event.target.value); setEditing(null); }}/>
        {query && <button type="button" disabled={busy} aria-label="Limpar pesquisa" onClick={()=>{setQuery(""); setEditing(null);}}><X size={15}/></button>}
      </div>
    </div>
    <div className={s.filters} role="group" aria-label="Filtrar por acesso">
      {filters.map(([key, label]) => <button key={key} type="button" aria-pressed={filter === key}
        disabled={busy} onClick={()=>select(key)}>
        <span>{label}</span><b>{items.filter(row=>row.flags[key]).length}</b>
      </button>)}
    </div>
    {feedback && <p className={s.feedback} data-ok={feedback.ok} role={feedback.ok ? "status" : "alert"}>
      {feedback.ok && <Check size={15}/>}{feedback.message}
    </p>}
    <section className={s.directory} aria-label="Contas de utilizadores" aria-busy={busy}>
      <div className={s.head} aria-hidden="true"><span>Conta</span><span>Acesso</span><span>Plano</span><span>Fim do período</span><span>Gestão</span></div>
      {shown.map(({member: m, flags}) => {
        const name = m.name?.trim().replace(/\s-$/, "") || m.email?.split("@")[0] || "Utilizador";
        const status = flags.admin ? "Administrador" : flags.included ? "Acesso incluído" : flags.paid ? "Subscrição ativa" : "Sem acesso";
        const editingThis = editing === m.id;
        const action = m.complimentary ? "Retirar acesso incluído" : "Oferecer acesso";
        return <article className={s.member} key={m.id} aria-label={m.email || name}>
          <div className={s.row}>
            <div className={s.identity}><span aria-hidden="true">{name.slice(0,1).toLocaleUpperCase("pt")}</span>
              <div><h2>{name}</h2><p>{m.email}</p></div>
            </div>
            <div><span className={s.status} data-kind={flags.admin ? "admin" : flags.inactive ? "inactive" : "active"}>{status}</span></div>
            <div className={s.plan}><small>Plano</small>{findPlan(m.plan)?.name || "—"}
              {m.cancel_at_period_end && <p>Renovação cancelada</p>}
            </div>
            <div className={s.expiry}><small>Fim do período</small>
              {m.paid_until && Number.isFinite(Date.parse(m.paid_until)) ? date.format(new Date(m.paid_until)) : "—"}
            </div>
            <div className={s.actions}>{flags.admin ?
              <span><LockKeyhole size={13}/>Protegido</span> :
              <button type="button" aria-label={action+" · "+(m.email || name)} aria-expanded={editingThis} disabled={busy}
                onClick={()=>{ setEditing(editingThis ? null : m.id); setFeedback(null); }}>{action}</button>}
            </div>
          </div>
          {editingThis && <div className={s.confirm}>
            <div><strong>{action} a {m.email || name}?</strong>
              <p>{m.complimentary ? (flags.paid ? "A subscrição paga mantém-se ativa." :
                "Esta conta ficará sem acesso ao painel até ter uma subscrição ativa.") :
                "A conta poderá entrar sem subscrição. As cobranças existentes mantêm-se."}</p>
            </div>
            <button type="button" disabled={busy} onClick={()=>setEditing(null)}>Cancelar</button>
            <button type="button" disabled={busy} onClick={()=>submit(m)}>{busy ? "A guardar…" : "Confirmar"}</button>
          </div>}
        </article>;
      })}
      {!shown.length && <p className={s.empty}>Nenhuma conta corresponde à pesquisa e ao filtro selecionados.</p>}
    </section>
  </>;
}
