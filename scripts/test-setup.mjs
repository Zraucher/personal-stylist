// Run: node --test scripts/test-setup.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { setupSteps } from "../src/lib/profile/setup.ts";

test("a new person has every step open", () => {
  const s = setupSteps({ location: null, closetSize: 0, hasPalette: false });
  assert.deepEqual(s.map((x) => x.done), [false, false, false, false, false]);
});
test("steps close as the profile fills in", () => {
  const s = setupSteps({ location: " Las Vegas ", closetSize: 8, hasPalette: true, hasFit: true, alertsDecided: true });
  assert.ok(s.every((x) => x.done));
  assert.equal(setupSteps({ location: "  ", closetSize: 7, hasPalette: false }).filter((x) => x.done).length, 0);
});
test("the new steps link to their Profile cards", () => {
  const s = setupSteps({ location: null, closetSize: 0, hasPalette: false });
  assert.equal(s.find((x) => x.id === "fit").href, "/profile#fit");
  assert.equal(s.find((x) => x.id === "alerts").href, "/profile#notifications");
});
