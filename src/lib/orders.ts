import { sha256 } from "./complete";
import { adjustStock, findDelivery, isLive, productSlug, quote, type Brain } from "./catalog";
import { normalizeBdPhone, scoreFakeOrder, type FakeOrderScore } from "./paylinks";

/**
 * Public product/order page backend (AiPraktor-spec flow, clean-room).
 * Demo-safe: in-memory store until DB turn-on, COD only, nothing charged/sent.
 * Live plugs: replace orderStore() with DB repo; team queue with real
 * notification send (Meta/WhatsApp/SMS) once credentials exist. Status-link
 * token hashed at rest, constant-time compare; phone masked in customer view.
 */
export type PublicOrderStatus = "pending" | "confirmed" | "shipped" | "delivered" | "cancelled";
export type OrderItem = { productId: string; productName: string; sku: string; variant: string | null; qty: number; unitPrice: number };
export type PublicOrder = {
  id: string; productId: string; productName: string; sku: string; variant: string | null; qty: number;
  unitPrice: number; subtotal: number; delivery: number | null; discount: number; total: number;
  zone: string; eta: string; status: PublicOrderStatus; payment: "COD"; at: number;
  customerName: string; customerPhone: string; customerAddress: string;
  history: { status: PublicOrderStatus; at: number }[]; tokenHash: string;
  items?: OrderItem[]; source?: "Website" | "Product page"; statusLabel?: string;
  deliveryChargeLater?: boolean; offerCode?: string | null;
  fakeScore?: Pick<FakeOrderScore, "score" | "verdict" | "action" | "reasons">;
};
export type TeamNotification = {
  id: string; kind: "new-order" | "status-change"; orderId: string; text: string;
  at: number; delivered: false;
};
export type OrderStore = { orders: Map<string, PublicOrder>; teamQueue: TeamNotification[] };
export const newOrderStore = (): OrderStore => ({ orders: new Map(), teamQueue: [] });

const hash = sha256;
const maskPhone = (p: string) => p.length >= 7 ? `${p.slice(0, 3)}****${p.slice(-3)}` : "****";
export function publicOrderView(o: PublicOrder) {
  const rest = { ...o, customerPhone: maskPhone(o.customerPhone) } as Partial<PublicOrder>;
  delete rest.tokenHash; delete rest.customerAddress;
  return rest as Omit<PublicOrder, "tokenHash" | "customerAddress">;
}
export type PublicOrderView = ReturnType<typeof publicOrderView>;

export function orderBill(o: PublicOrderView, statusPath: string) {
  const m = (n: number) => `৳${n.toLocaleString("en-BD")}`;
  return {
    title: `Bill · Order ${o.id}`,
    lines: [
      `${o.productName}${o.variant ? ` (${o.variant})` : ""} × ${o.qty} — ${m(o.subtotal)}`,
      o.delivery === null ? `Delivery zone unset — charge confirm kore janano hobe (charge later)` : `Delivery (${o.zone}, ${o.eta}) — ${o.delivery === 0 ? "free" : m(o.delivery)}`,
      ...(o.discount ? [`Discount — -${m(o.discount)}`] : []),
      `Total COD — ${m(o.total)} (nothing charged online)`,
      `Status: ${o.status} — team will confirm by phone.`,
    ],
    statusPath,
  };
}

export function createPublicOrder(store: OrderStore, brain: Brain, input: {
  productId: string; variant?: string; qty?: number; zone?: string;
  name: string; phone: string; address: string; discountReq?: number; offerCode?: string;
  items?: { productId: string; variant?: string; qty: number }[]; source?: "Website" | "Product page";
}, now = Date.now()): { order?: PublicOrderView; bill?: ReturnType<typeof orderBill>;
  notification?: TeamNotification; token?: string; statusPath?: string; error?: string } {
  if (brain.shop && !brain.shop.open) return { error: "Shop ekhon closed — order neya hocche na." };
  const rawItems = input.items?.length ? input.items : [{ productId: input.productId, variant: input.variant, qty: input.qty ?? 1 }];
  const resolved = rawItems.map((i) => ({ ...i, qty: Math.max(1, Math.min(99, Math.floor(i.qty || 1))),
    product: brain.products.find((p) => isLive(p) && (p.id === i.productId || p.sku.toLowerCase() === String(i.productId).toLowerCase() || productSlug(p) === String(i.productId).toLowerCase())) }));
  if (resolved.some((i) => !i.product)) return { error: "Product not in catalog." };
  const product = resolved[0].product!;
  const qty = resolved.reduce((sum, i) => sum + i.qty, 0);
  let variant: string | null = null;
  const items: OrderItem[] = [];
  for (const i of resolved) {
    let vLabel: string | null = null;
    if (i.product!.variants.length) {
      const v = i.product!.variants.find((x) => x.label.toLowerCase() === String(i.variant ?? "").trim().toLowerCase());
      if (!v) return { error: `Size/option choose korun: ${i.product!.variants.map((x) => x.label).join(", ")}.` };
      if (v.stock < i.qty) return { error: `${v.label} stock ${v.stock} only — order not created.` };
      vLabel = v.label;
    }
    if (i.product!.stock < i.qty) return { error: `Stock ${i.product!.stock} only — order not created.` };
    items.push({ productId: i.product!.id, productName: i.product!.name, sku: i.product!.sku, variant: vLabel, qty: i.qty, unitPrice: i.product!.priceBdt });
  }
  variant = items[0].variant;
  const name = input.name.trim().slice(0, 80), address = input.address.trim().slice(0, 300);
  const phone = input.phone.replace(/[\s-]/g, "").slice(0, 20);
  if (!/^01[3-9]\d{8}$/.test(phone)) return { error: "Valid BD mobile needed (01XXXXXXXXX)." };
  if (!name || !address) return { error: "Name and address needed." };
  const banned = (brain.bannedPhones ?? []).map((x) => normalizeBdPhone(x)).filter(Boolean);
  if (banned.includes(normalizeBdPhone(phone))) return { error: "Ei number theke order neya jacche na — shop e jogajog korun." };
  const rule = input.zone ? findDelivery(input.zone, brain) : null; // unset zone: order arrives, charge later
  const subtotal = items.reduce((sum, i) => sum + i.unitPrice * i.qty, 0);
  const single = quote(product, items[0].qty, rule, input.discountReq ?? 0, brain, { offerCode: input.offerCode });
  const delivery = !rule ? null : rule.freeAboveBdt !== null && subtotal >= rule.freeAboveBdt ? 0 : rule.chargeBdt;
  const q = { subtotal, delivery, discount: Math.min(single.discount, subtotal), total: subtotal + (delivery ?? 0) - Math.min(single.discount, subtotal) };
  const token = globalThis.crypto.randomUUID().replace(/-/g, "");
  const order: PublicOrder = {
    id: `ORD-${now.toString(36).toUpperCase()}-${store.orders.size + 1}`,
    productId: product.id, productName: product.name, sku: product.sku, variant, qty,
    unitPrice: product.priceBdt, subtotal: q.subtotal, delivery: q.delivery, discount: q.discount,
    total: q.total, zone: rule?.zone ?? "Unset — charge later", eta: rule?.eta ?? "confirm later", status: "pending", payment: "COD", at: now,
    items, source: input.source ?? (input.items?.length ? "Website" : "Product page"),
    statusLabel: "Pending Website", deliveryChargeLater: !rule, offerCode: single.offer,
    customerName: name, customerPhone: phone, customerAddress: address,
    history: [{ status: "pending", at: now }], tokenHash: hash(token),
  };
  const prior = [...store.orders.values()].filter((o) => normalizeBdPhone(o.customerPhone) === normalizeBdPhone(phone));
  const fake = scoreFakeOrder({ id: order.id, totalBdt: order.total, qty, name, phone, address, payment: "COD",
    previousOrders: prior.filter((o) => o.status === "delivered").length,
    previousCancelsOrReturns: prior.filter((o) => o.status === "cancelled").length,
    samePhoneOrders24h: prior.filter((o) => now - o.at < 86400_000).length,
    orderedAtHourDhaka: Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Dhaka", hour: "2-digit", hour12: false }).format(new Date(now))) });
  order.fakeScore = { score: fake.score, verdict: fake.verdict, action: fake.action, reasons: fake.reasons };
  const stockError = adjustStock(brain, items, -1);
  if (stockError) return { error: stockError };
  store.orders.set(order.id, order);
  const notification: TeamNotification = {
    id: `ntf-${order.id}`, kind: "new-order", orderId: order.id, at: now, delivered: false,
    text: `New Pending Website order ${order.id}: ${items.map((i) => `${i.productName}${i.variant ? ` (${i.variant})` : ""} × ${i.qty}`).join(", ")}, total ৳${order.total.toLocaleString("en-BD")} COD, ${order.zone}${order.deliveryChargeLater ? " (delivery charge later)" : ""}. Fake-order score ${order.fakeScore!.score} (${order.fakeScore!.verdict}/${order.fakeScore!.action}). Confirm by phone (demo queue — no message sent).`,
  };
  store.teamQueue.unshift(notification);
  const statusPath = `/order/status/${order.id}?token=${token}`;
  const view = publicOrderView(order);
  return { order: view, bill: orderBill(view, statusPath), notification, token, statusPath };
}

export function getPublicOrder(store: OrderStore, id: string, token: string): PublicOrderView | null {
  const order = store.orders.get(id);
  if (!order || !token) return null;
  const a = hash(token), b = order.tokenHash;
  if (a.length !== b.length || [...a].reduce((acc, c, i) => acc | (c.charCodeAt(0) ^ b.charCodeAt(i)), 0) !== 0) return null;
  return publicOrderView(order);
}

const NEXT: Record<PublicOrderStatus, PublicOrderStatus[]> = {
  pending: ["confirmed", "cancelled"], confirmed: ["shipped", "cancelled"],
  shipped: ["delivered", "cancelled"], delivered: [], cancelled: [],
};
/** Team status change; customer link reads same store, so it syncs. */
export function updatePublicOrderStatus(store: OrderStore, id: string,
  status: PublicOrderStatus, now = Date.now(), brain?: Brain): { order?: PublicOrderView; error?: string } {
  const order = store.orders.get(id);
  if (!order) return { error: "Order not found." };
  if (!NEXT[order.status].includes(status)) return { error: `Cannot move ${order.status} → ${status}.` };
  order.status = status;
  if (status === "cancelled" && brain) adjustStock(brain, order.items ?? [{ productId: order.productId, variant: order.variant, qty: order.qty }], 1);
  order.history.push({ status, at: now });
  store.teamQueue.unshift({
    id: `ntf-${id}-${now}`, kind: "status-change", orderId: id, at: now, delivered: false,
    text: `Order ${id} → ${status} (demo queue — customer status link updated, no message sent).`,
  });
  return { order: publicOrderView(order) };
}

const globalStore = globalThis as unknown as { __cbotOrderStore?: OrderStore };
export const orderStore = () => (globalStore.__cbotOrderStore ??= newOrderStore());
