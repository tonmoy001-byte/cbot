import test from "node:test";
import assert from "node:assert/strict";
import { can, setupSteps } from "../src/lib/seed";
import { emptyBrain } from "../src/lib/catalog";
import { emptyEngine } from "../src/lib/conversation";
import { createPlatformStore } from "../src/lib/platform";
test("RBAC owner can manage billing, viewer cannot reply", () => {
  assert.equal(can("owner", "billing:manage"), true);
  assert.equal(can("viewer", "inbox:reply"), false);
  assert.equal(can("agent", "inbox:reply"), true);
});
test("setup checklist has 12 steps", () => { assert.equal(setupSteps.length, 12); });
test("runtime defaults contain no demo data", () => {
  assert.equal(emptyBrain.products.length, 0);
  assert.equal(emptyBrain.knowledge.length, 0);
  assert.equal(emptyBrain.shop?.name, "");
  assert.equal(emptyEngine().conversations.length, 0);
  assert.equal(emptyEngine().credits, 0);
  const store = createPlatformStore();
  assert.equal(store.orders.length, 0);
  assert.equal(store.products.length, 0);
  assert.equal(store.team.length, 0);
});
