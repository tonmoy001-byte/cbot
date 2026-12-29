import { test } from "node:test";
import assert from "node:assert/strict";
import { fixtureBrain } from "../src/lib/catalog";
import { applyPayload, fixtureEngine } from "../src/lib/conversation";
import { createPublicOrder, getPublicOrder, newOrderStore, updatePublicOrderStatus } from "../src/lib/orders";
import { productCard } from "../src/lib/sequence";

const customer = { name: "Demo Buyer", phone: "01712345678", address: "Mirpur, Dhaka" };

test("card -> product page -> size -> Buy Now checkout -> order Pending + bill + team queue", () => {
  // Card: exactly Order/Details, both open real pages when origin known.
  const tshirt = fixtureBrain.products.find((p) => p.id === "p4")!;
  const card = productCard(tshirt, "https://shop.example");
  assert.deepEqual(card.buttons.map((b) => [b.title, b.url]), [
    ["Order korun", "https://shop.example/order/p4"],
    ["Details", "https://shop.example/landing/cotton-t-shirt"],
  ]);
  // Chat payload path still grounded (no origin).
  const s = applyPayload(fixtureEngine(), fixtureBrain, "c1", "CBOT_DETAILS:p4");
  assert.match(s.conversations[0].messages.at(-2)!.text, /DEMO-004/);

  const store = newOrderStore();
  // Size required, out-of-stock size rejected, nothing created.
  assert.match(createPublicOrder(store, fixtureBrain,
    { productId: "p4", zone: "Dhaka", ...customer }).error!, /Size\/option/);
  assert.match(createPublicOrder(store, fixtureBrain,
    { productId: "p4", variant: "L", zone: "Dhaka", ...customer }).error!, /stock 0/);
  assert.equal(store.orders.size, 0);

  // Buy Now checkout: name/mobile/address, no messaging.
  const r = createPublicOrder(store, fixtureBrain,
    { productId: "p4", variant: "M", qty: 2, zone: "Dhaka", ...customer });
  assert.equal(r.error, undefined);
  assert.equal(r.order?.status, "pending");
  assert.equal(r.order?.variant, "M");
  assert.equal(r.order?.subtotal, 1300);
  assert.equal(r.order?.delivery, 60);
  assert.equal(r.order?.eta, "1-2 working days");
  assert.equal(r.order?.total, 1360);
  assert.equal(r.order?.customerPhone, "017****678"); // masked in customer view
  assert.ok(r.statusPath?.startsWith(`/order/status/${r.order!.id}?token=`));
  // Bill/receipt for customer chat/page.
  assert.match(r.bill!.title, /Bill · Order/);
  assert.ok(r.bill!.lines.some((l) => l.includes("Total COD") && l.includes("1,360")));
  assert.equal(r.bill!.statusPath, r.statusPath);
  // Team notification queue entry, not fake-delivered.
  assert.equal(store.teamQueue.length, 1);
  assert.equal(store.teamQueue[0].kind, "new-order");
  assert.equal(store.teamQueue[0].delivered, false);
  assert.match(store.teamQueue[0].text, /Pending Website order/);
});

test("status changes reflect on customer status link (same demo store)", () => {
  const store = newOrderStore();
  const r = createPublicOrder(store, fixtureBrain,
    { productId: "p1", variant: "White", qty: 1, zone: "Outside Dhaka", ...customer });
  const id = r.order!.id, token = r.token!;
  assert.equal(getPublicOrder(store, id, token)?.status, "pending");
  assert.equal(getPublicOrder(store, id, "wrong"), null);
  // Invalid jump rejected, valid path syncs.
  assert.match(updatePublicOrderStatus(store, id, "delivered").error!, /Cannot move/);
  assert.equal(updatePublicOrderStatus(store, id, "confirmed").order?.status, "confirmed");
  assert.equal(getPublicOrder(store, id, token)?.status, "confirmed");
  updatePublicOrderStatus(store, id, "shipped");
  const view = getPublicOrder(store, id, token)!;
  assert.equal(view.status, "shipped");
  assert.deepEqual(view.history.map((h) => h.status), ["pending", "confirmed", "shipped"]);
  assert.equal(store.teamQueue[0].kind, "status-change");
  assert.equal(store.teamQueue[0].delivered, false);
});
