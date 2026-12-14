"use server";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { billingRpc, requireAdmin } from "@/lib/billing/server";
import { z } from "zod";
const change = z.object({
  target: z.string().uuid(),
  action: z.enum(["grant_access", "revoke_access", "resolve_contact"]),
});

export async function updateAdminAction(form: FormData) {
  const admin = await requireAdmin();
  // Next also checks Origin against the request host for server actions.
  const source = (await headers()).get("sec-fetch-site");
  if ((source && source !== "same-origin") || form.getAll("target").length !== 1 || form.getAll("action").length !== 1) {
    throw new Error("Pedido de administração inválido.");
  }
  const parsed = change.safeParse({ target: form.get("target"), action: form.get("action") });
  if (!parsed.success || parsed.data.target.toLowerCase() === admin.id.toLowerCase()) {
    throw new Error("Alteração de acesso inválida.");
  }
  // The RPC rechecks the actor's current role, protects other administrators
  // and records the change in the same transaction.
  await billingRpc("revflow_admin_update", {
    p_actor: admin.id, p_target: parsed.data.target, p_action: parsed.data.action,
  });
  revalidatePath("/admin");
}
