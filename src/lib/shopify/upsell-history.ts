import "server-only";
import { serverEnv } from "@/lib/env";
import { paidAfterSellEvents, mergePaidAfterSells } from "./upsell-evidence";
import { readUpsellHistory, storedBasket } from "@/lib/live/upsell-history";

const fields = `id name test cancelledAt transactions(first: 100) {
  id kind status test processedAt createdAt amountSet { shopMoney { amount currencyCode } }
} agreements(first: $agreementsFirst, after: $agreementsAfter) {
  pageInfo { hasNextPage endCursor } edges { cursor node {
    __typename happenedAt app { title }
    sales(first: 5, after: $salesAfter) { pageInfo { hasNextPage endCursor }
      nodes { __typename actionType quantity totalAmount { shopMoney { amount currencyCode } } }
    }
  } }
}`;
const variables = `$agreementsFirst: Int!, $agreementsAfter: String, $salesAfter: String`;
const pageQuery = `query RevFlowAfterSellHistory($after: String, ${variables}) {
  orders(first: 5, after: $after, sortKey: CREATED_AT, query: "tag:'AfterSell Upsell'") {
    pageInfo { hasNextPage endCursor } nodes { ${fields} }
  }
}`;
const orderQuery = `query RevFlowAfterSellOrder($id: ID!, ${variables}) { order(id: $id) { ${fields} } }`;

async function request(shop: string, token: string, query: string, variables: Record<string, unknown>): Promise<any> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const response = await fetch(`https://${shop}/admin/api/${serverEnv.shopify.apiVersion}/graphql.json`, {
      method: "POST", headers: { "X-Shopify-Access-Token": token, "Content-Type": "application/json" },
      body: JSON.stringify({ query, variables: { agreementsFirst: 10, agreementsAfter: null, salesAfter: null, ...variables } }),
      cache: "no-store", signal: AbortSignal.timeout(20_000),
    });
    const body = await response.json();
    if (response.status === 429 || body.errors?.some((e: any) => e.extensions?.code === "THROTTLED")) {
      await new Promise(r => setTimeout(r, 1000 * (attempt + 1))); continue;
    }
    if (!response.ok || body.errors?.length || !body.data) {
      // GraphQL messages describe schema/access errors, never tokens or orders.
      throw new Error(body.errors?.map((e: any) => e.message).join(" · ") || `Shopify indisponível (${response.status}).`);
    }
    return body.data;
  }
  throw new Error("A Shopify está ocupada. Continua a recuperação dentro de momentos.");
}

async function completeOrder(shop: string, token: string, order: any) {
  if (!order) throw new Error("A Shopify não disponibilizou a encomenda.");
  // Never silently truncate an unusually large order/edit history.
  if (order.transactions.length === 100) throw new Error("A encomenda tem mais pagamentos do que o limite de consulta.");
  let page = order.agreements, before: string | null = null;
  const edges: any[] = [];
  for (let pages = 0; pages < 100; pages++) {
    for (const edge of page.edges) {
      let sales = edge.node.sales;
      for (let batches = 0; sales.pageInfo.hasNextPage; batches++) {
        if (batches === 100) throw new Error("Histórico de artigos demasiado extenso.");
        const more = await request(shop, token, orderQuery, { id: order.id, agreementsFirst: 1,
          agreementsAfter: before, salesAfter: sales.pageInfo.endCursor });
        const next = more.order?.agreements?.edges?.[0];
        if (!next || next.cursor !== edge.cursor) throw new Error("O histórico foi alterado; repete a recuperação.");
        edge.node.sales.nodes.push(...next.node.sales.nodes);
        sales = next.node.sales;
      }
      edges.push(edge); before = edge.cursor;
    }
    if (!page.pageInfo.hasNextPage) { order.agreements.edges = edges; return order; }
    page = (await request(shop, token, orderQuery, { id: order.id, agreementsAfter: page.pageInfo.endCursor })).order.agreements;
  }
  throw new Error("Histórico de edições demasiado extenso.");
}

export async function fetchAfterSellEvents(shop: string, token: string, id: string) {
  const data = await request(shop, token, orderQuery, { id: `gid://shopify/Order/${id}` });
  return paidAfterSellEvents(await completeOrder(shop, token, data.order));
}

export async function recoverAfterSellPage(db: any, conn: { id: string; user_id: string; shop_domain: string }, token: string, after: string | null) {
  const data = await request(conn.shop_domain, token, pageQuery, { after });
  let marked = 0, verified = 0, absent = 0;
  const unresolved: string[] = [];
  for (const entry of data.orders.nodes) {
    const order = await completeOrder(conn.shop_domain, token, entry);
    const events = paidAfterSellEvents(order);
    if (!events.length) {
      if (!order.test && !order.cancelledAt) {
        const charges = order.transactions.filter((t: any) => !t.test && t.status === "SUCCESS" && ["SALE", "CAPTURE"].includes(t.kind));
        const failed = order.transactions.some((t: any) => ["FAILURE", "ERROR"].includes(t.status) && ["SALE", "CAPTURE"].includes(t.kind));
        unresolved.push(`${order.name}: ${charges.length === 1 && failed ? "o pagamento adicional falhou" : "sem pagamento adicional correspondente"}.`);
      }
      continue;
    }
    verified++;
    const shopifyId = String(order.id).split("/").pop();
    for (let attempt = 0; attempt < 3; attempt++) {
      const { data: stored, error } = await db.from("orders").select("id,raw,updated_at,total_price,currency,processed_at,financial_status")
        .eq("user_id", conn.user_id).eq("shopify_connection_id", conn.id).eq("shopify_order_id", shopifyId).maybeSingle();
      if (error) throw error;
      if (!stored) { absent++; break; }
      const globe = mergePaidAfterSells(stored.raw?.globe, events, storedBasket(stored));
      // Nothing new: neither a payment nor what a known payment was worth.
      if (JSON.stringify(globe) === JSON.stringify(readUpsellHistory(stored.raw?.globe))) break;
      const saved = await db.from("orders").update({ raw: { ...stored.raw, globe } })
        .eq("user_id", conn.user_id).eq("shopify_connection_id", conn.id).eq("id", stored.id)
        .eq("updated_at", stored.updated_at).select("id");
      if (saved.error) throw saved.error;
      if (saved.data?.length) { marked++; break; }
      if (attempt === 2) throw new Error("Uma encomenda está a atualizar; continua a recuperação.");
    }
  }
  return { scanned: data.orders.nodes.length, verified, marked, absent, unresolved,
    cursor: data.orders.pageInfo.hasNextPage ? data.orders.pageInfo.endCursor as string : null };
}
