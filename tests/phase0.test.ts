import test from "node:test";
import assert from "node:assert/strict";
import { can, setupProgress, setupSteps, demoShop } from "../src/lib/seed";
test("RBAC owner can manage billing, viewer cannot reply", () => {
  assert.equal(can("owner", "billing:manage"), true);
  assert.equal(can("viewer", "inbox:reply"), false);
  assert.equal(can("agent", "inbox:reply"), true);
});
test("setup checklist has 12 steps", () => { assert.equal(setupSteps.length, 12); assert.equal(setupProgress(), 2); });
test("seed shop is labelled demo", () => { assert.match(demoShop.name, /Demo/); assert.ok(demoShop.products.every((p) => p.name.includes("demo"))); });
