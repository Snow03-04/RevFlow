import "server-only";
import { MessagesSquare, ScrollText, Settings2 } from "lucide-react";
import { billingRpc, requireAdmin } from "@/lib/billing/server";
import { billingReady } from "@/lib/billing/stripe";
import { PLANS } from "@/lib/billing/plans";
import { Members, type Member } from "@/components/admin/members";
import base from "@/components/admin/ranking.module.css";
import s from "@/components/admin/members.module.css";
import { updateAdminAction } from "./actions";

type Contact = { id: string; name: string; email: string; subject: string; message: string; status: string; created_at: string };
type Overview = {
  members: Member[];
  contacts: Contact[];
  audit: { actor: string; target: string; action: string; created_at: string }[];
};
const actionNames: Record<string, string> = {
  grant_access: "Atribuiu acesso incluído", revoke_access: "Retirou acesso incluído", resolve_contact: "Tratou um pedido",
};
const timestamp = (value: string) => new Date(value).toLocaleString("pt-PT", {
  timeZone: "Europe/Lisbon", dateStyle: "short", timeStyle: "short",
});

function Support({ contacts }: { contacts: Contact[] }) {
  const count = contacts.filter(c=>c.status === "open").length;
  return <main className={base.board}>
    <div className={base.tools}>
      <div>
        <span className={base.kicker}><MessagesSquare size={15}/> Administração</span>
        <h1>Apoio e privacidade</h1>
      </div>
      <span className={s.status} data-kind="admin">{count} {count === 1 ? "pedido aberto" : "pedidos abertos"}</span>
    </div>
    <p className={s.info}>Usa o contacto indicado para responder. Marcar um pedido como tratado não envia emails.</p>
    {!contacts.length && <p className={s.empty}>Ainda não há mensagens.</p>}
    {contacts.map(c=><details key={c.id} className={s.drawer}>
      <summary><span className={s.status} data-kind={c.status === "open" ? "active" : "inactive"}>{c.status === "open" ? "Aberto" : "Tratado"}</span>
        <strong>{c.subject}</strong><span>{c.name} · {timestamp(c.created_at)}</span>
      </summary>
      <div>
        <p>{c.email} · Referência {c.id}</p>
        <p className={s.message}>{c.message}</p>
        {c.status === "open" && <form action={updateAdminAction}>
          <input type="hidden" name="target" value={c.id}/><input type="hidden" name="action" value="resolve_contact"/>
          <button type="submit">Marcar como tratado</button>
        </form>}
      </div>
    </details>)}
  </main>;
}

export async function Management({ support }: { support: boolean }) {
  await requireAdmin();
  const data = await billingRpc<Overview>("revflow_admin_overview");
  if (support) return <Support contacts={data.contacts}/>;
  const labels = new Map(data.members.map(m=>[m.id, m.email || m.name || "Conta"]));
  const setup = [
    [!!process.env.STRIPE_SECRET_KEY, "Pagamentos Stripe"],
    [!!process.env.STRIPE_WEBHOOK_SECRET, "Confirmação de pagamentos"],
    [!!(process.env.REVFLOW_LEGAL_NAME && process.env.REVFLOW_LEGAL_ADDRESS), "Identificação e morada do prestador"],
    [!!process.env.REVFLOW_SUPPORT_EMAIL, "Email de apoio"],
  ] as const;
  return <main className={base.board}>
    <Members members={data.members} checkedAt={Date.now()} updateAction={updateAdminAction}/>
    <details className={s.drawer}>
      <summary><ScrollText size={17}/>Registo de ações administrativas</summary>
      <div>
        {data.audit.map((a,i)=><p key={i}>
          {timestamp(a.created_at)} · {labels.get(a.actor) || "Administrador"} · {actionNames[a.action] || "Ação administrativa"} · {labels.get(a.target) || a.target}
        </p>)}
        {!data.audit.length && <p>Sem ações registadas.</p>}
      </div>
    </details>
    <details className={s.drawer}>
      <summary><Settings2 size={17}/>Subscrições e configuração</summary>
      <div>
        <p>{billingReady() ? "Pagamentos configurados. A Stripe confirma as subscrições." : "As cobranças estão desativadas."}</p>
        {setup.map(([ready, label])=><p key={label}>{ready ? "✓" : "○"} {label}</p>)}
        <p>{PLANS.map(plan=>plan.name+" "+plan.price+" €").join(" · ")}. Renovação automática.</p>
      </div>
    </details>
  </main>;
}
