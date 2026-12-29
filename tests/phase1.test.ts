import test from "node:test";
import assert from "node:assert/strict";
import { answer, answerHealth, cappedDiscount, detectLang, quote, fixtureBrain } from "../src/lib/catalog";

test("unknown product clarifies, no invented price, no handover lock", () => {
  const r = answer("iPhone price koto?", fixtureBrain);
  assert.equal(r.source, "clarify"); assert.equal(r.mockCredit, 0); assert.ok(!/৳\d/.test(r.text));
});
test("greeting is free saved reply; greeting+earbuds grounded", () => {
  const hi = answer("hi", fixtureBrain);
  assert.equal(hi.source, "saved-reply"); assert.equal(hi.mockCredit, 0);
  assert.match(hi.text, /cbot AI assistant/);
  assert.match(answer("hi, earbuds dam koto", fixtureBrain).text, /Wireless earbuds \(demo\) — ৳1,450, stock 18/);
  assert.match(answer("earbuds dam koto?", fixtureBrain).text, /৳1,450/);
});
test("explicit human and angry hand over; order intent asks details", () => {
  assert.equal(answer("human er sathe kotha bolbo", fixtureBrain).source, "handover");
  assert.equal(answer("khub birokto, complaint ache", fixtureBrain).source, "handover");
  const order = answer("earbuds order korte chai", fixtureBrain);
  assert.match(order.text, /৳1,450/); assert.match(order.text, /name, phone/);
  assert.equal(answer("order korte chai", fixtureBrain).source, "clarify");
});
test("out-of-stock size honest, in-stock size shown", () => {
  assert.match(answer("T-shirt L size ache?", fixtureBrain).text, /stock e nai/);
  assert.match(answer("T-shirt M size ache?", fixtureBrain).text, /stock 12/);
});
test("fake discount above cap is capped in code", () => {
  assert.equal(cappedDiscount(500, fixtureBrain, { offerCode: "WELCOME", productCode: "DEMO-001" }).discount, 100);
  assert.equal(cappedDiscount(500, fixtureBrain).discount, 0); // public discount needs offer code
  assert.match(answer("earbuds 500 taka discount WELCOME total dhaka", fixtureBrain).text, /max cap ৳100/);
  assert.match(answer("earbuds 500 taka discount WELCOME total dhaka", fixtureBrain).text, /Total ৳1,410/);
});
test("delivery total maths + free above threshold", () => {
  assert.equal(quote(fixtureBrain.products[0], 1, fixtureBrain.delivery[0], 0, fixtureBrain).total, 1510);
  assert.equal(quote(fixtureBrain.products[0], 2, fixtureBrain.delivery[0], 0, fixtureBrain).delivery, 0);
  assert.match(answer("2 ta earbuds total dhaka", fixtureBrain).text, /Total ৳2,900/);
});
test("saved reply before AI and free", () => {
  const r = answer("delivery time koto?", fixtureBrain);
  assert.equal(r.source, "saved-reply"); assert.equal(r.mockCredit, 0);
});
test("Bangla, Banglish, English queries grounded", () => {
  assert.equal(detectLang("ইয়ারবাডের দাম কত?"), "bn");
  assert.match(answer("ইয়ারবাডের দাম কত?", fixtureBrain).text, /৳1,450/);
  assert.equal(detectLang("earbuds dam koto?"), "banglish");
  assert.match(answer("earbuds dam koto?", fixtureBrain).text, /৳1,450/);
  assert.equal(detectLang("How much are the earbuds?"), "en");
  assert.match(answer("How much are the earbuds?", fixtureBrain).text, /৳1,450/);
});
test("stock-out product and knowledge answer", () => {
  assert.match(answer("charger ache?", fixtureBrain).text, /stock out/);
  assert.match(answer("warranty ache?", fixtureBrain).text, /7-day replacement/);
});
test("answer health all pass", () => { assert.ok(answerHealth(fixtureBrain).every((h) => h.pass)); });
