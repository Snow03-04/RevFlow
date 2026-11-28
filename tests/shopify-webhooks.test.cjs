process.env.NEXT_PUBLIC_APP_URL = "https://revflow.example";
require("../scripts/register-ts.cjs");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const Module = require("node:module");
let hooks = [], created = [];
const original = Module._load;
Module._load = function (request, ...args) {
  if (request === "@/lib/env") return { clientEnv: { appUrl: "https://revflow.example" } };
  if (request === "@/lib/shopify/client") return {
    shopifyGet: async () => ({ data: { webhooks: hooks } }),
    shopifyPost: async (_shop, _token, _path, { webhook }) => {
      created.push(webhook); return { webhook: { id: 100 + created.length } };
    },
  };
  return original.call(this, request, ...args);
};
const { PAID_UPSELL_TOPICS, registerShopifyWebhooks, ensureShopifyWebhooks, webhookAddress } = require("../src/lib/shopify/webhooks.ts");
Module._load = original;

test("existing custom-app subscriptions gain updates/payment without replacing the old hooks", async () => {
  const address = webhookAddress();
  hooks = ["orders/create", "orders/cancelled", "app/uninstalled"].map((topic, i) => ({ id: i + 1, topic, address }));
  created = [];
  const ids = await registerShopifyWebhooks("a.myshopify.com", "token", PAID_UPSELL_TOPICS);
  assert.deepEqual(created.map(h => h.topic), ["orders/updated", "orders/paid"]);
  assert.deepEqual(ids, [1,2,3,101,102]);
  hooks.push(...created.map((h, i) => ({ ...h, id: 101 + i })));
  created = [];
  await registerShopifyWebhooks("a.myshopify.com", "token", PAID_UPSELL_TOPICS);
  assert.deepEqual(created, []);
  assert.equal(webhookAddress("http://localhost:3000"), null);
});

test("routine imports do not enable extra events on stores the owner did not select", async () => {
  created = [];
  const db = { from: () => { throw new Error("no write expected"); } };
  await ensureShopifyWebhooks(db, { id: "other", user_id: "u", auth_type: "client_credentials", webhook_ids: [1,2,3] }, "token");
  assert.deepEqual(created, []);
});
