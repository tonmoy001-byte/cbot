import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import { findDelivery, quote, type Brain } from "./catalog";

/** Public product order page backend. In-memory until DB turn-on; labelled demo. */
export type PublicOrder = {
  id: string; productId: string; productName: string; qty: number;
  subtotal: number; delivery: number; discount: number; total: number; zone: string;
  status: "pending"; payment: "COD"; at: number; tokenHash: string;
};
const hash = (t: string) => createHash("sha256").update(t).digest("hex");

export function createPublicOrder(store: Map<string, PublicOrder>, brain: Brain, input: {
  productId: string; qty?: number; zone: string; name: string; phone: string; address: string; discountReq?: number;
}, now = Date.now()): { order?: Omit<PublicOrder, "tokenHash">; token?: string; statusPath?: string; error?: string } {
  const product = brain.products.find((p) => p.id === input.productId);
  if (!product) return { error: "Product not in catalog." };
  const qty = Math.max(1, Math.min(99, Math.floor(input.qty ?? 1)));
  if (product.stock < qty) return { error: `Stock ${product.stock} only — order not created.` };
  if (!/^01[3-9]\d{8}$/.test(input.phone.replace(/[\s-]/g, ""))) return { error: "Valid BD mobile needed (01XXXXXXXXX)." };
  if (!input.name.trim() || !input.address.trim()) return { error: "Name and address needed." };
  const rule = findDelivery(input.zone, brain);
  if (!rule) return { error: "Delivery zone needed (Dhaka / outside Dhaka)." };
  const q = quote(product, qty, rule, input.discountReq ?? 0, brain);
  const token = randomUUID().replace(/-/g, "");
  const order: PublicOrder = {
    id: `ORD-${now.toString(36).toUpperCase()}-${store.size + 1}`,
    productId: product.id, productName: product.name, qty,
    subtotal: q.subtotal, delivery: q.delivery!, discount: q.discount, total: q.total!,
    zone: rule.zone, status: "pending", payment: "COD", at: now, tokenHash: hash(token),
  };
  store.set(order.id, order);
  const safe = { ...order, tokenHash: undefined }; delete (safe as Partial<PublicOrder>).tokenHash;
  return { order: safe, token, statusPath: `/order/status/${order.id}?token=${token}` };
}
export function getPublicOrder(store: Map<string, PublicOrder>, id: string, token: string) {
  const order = store.get(id);
  if (!order || !token) return null;
  const a = Buffer.from(hash(token)), b = Buffer.from(order.tokenHash);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  const safe = { ...order, tokenHash: undefined }; delete (safe as Partial<PublicOrder>).tokenHash;
  return safe;
}
const globalStore = globalThis as unknown as { __cbotOrders?: Map<string, PublicOrder> };
export const orderStore = () => (globalStore.__cbotOrders ??= new Map());
