// Static order indicators: no audio, map effects or additional network reads.
export function shopifyBadge() {
  const badge = document.createElement("span");
  badge.className = "badge";
  const icon = document.createElement("img");
  icon.className = "shopify-icon";
  icon.src = "/globe/shopify-glyph.png";
  icon.alt = "Shopify";
  icon.width = 20; icon.height = 22;
  icon.decoding = "async";
  badge.append(icon);
  return badge;
}

export function markPaidUpsell(row) {
  if (row.querySelector(".order-upsell")) return;
  const icon = document.createElement("span");
  icon.className = "order-upsell";
  icon.setAttribute("role", "img");
  icon.setAttribute("aria-label", "AfterSell pago");
  icon.title = "AfterSell pago";
  icon.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="6" width="18" height="12" rx="3"/><circle cx="12" cy="12" r="3"/><path d="M6 10v4m12-4v4"/></svg>';
  row.querySelector(".num")?.after(icon);
}
