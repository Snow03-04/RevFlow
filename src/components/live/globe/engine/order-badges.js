// Order indicators of the list: no audio and no additional network reads.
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

const PLUS = '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M6 2.4v7.2M2.4 6h7.2"/></svg>';
const RISE = '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2.6 6.4 6 3l3.4 3.4M2.6 10 6 6.6 9.4 10"/></svg>';

/**
 * The buyer also paid for a post-purchase offer (AfterSell): a mint medal on the bag (one more thing went
 * into it; a number from the second offer on) and, under the order's total, what the offers added.
 * Calling it again updates the same mark. `fresh` plays its arrival once: the payment was confirmed just now.
 *
 * @param {HTMLElement} row
 * @param {{ count?: number, amount?: string, title?: string, fresh?: boolean }} [mark]
 *   `amount` is already formatted ("+€18"); empty when what was added is not known.
 */
export function markPaidUpsell(row, { count = 1, amount = "", title = "AfterSell pago", fresh = false } = {}) {
  row.classList.add("upsold");
  let medal = row.querySelector(".up-medal");
  if (!medal) {
    medal = document.createElement("span");
    medal.className = "up-medal";
    medal.setAttribute("role", "img");
    (row.querySelector(".badge") ?? row).append(medal);
  }
  medal.setAttribute("aria-label", title);
  medal.title = title;
  if (count > 1) medal.textContent = String(Math.min(count, 9)); else medal.innerHTML = PLUS;

  let extra = row.querySelector(".up-amt");
  if (!extra) {
    extra = document.createElement("span");
    extra.className = "up-amt";
    row.append(extra);
  }
  extra.title = title;
  extra.innerHTML = RISE;
  const value = document.createElement("span");
  // `fig`: the eye and the privacy setting treat it as any other amount
  if (amount) { value.className = "fig"; value.textContent = amount; } else { value.className = "up-name"; value.textContent = "AfterSell"; }
  extra.append(value);

  if (fresh) {
    row.classList.remove("fresh", "up-in");
    void row.offsetWidth; // restart the arrival when a second offer is paid
    row.classList.add("up-in");
    // once it has played, the row is an ordinary marked row again
    clearTimeout(row._upsellArrival);
    row._upsellArrival = setTimeout(() => row.classList.remove("up-in"), 3400);
  }
}
