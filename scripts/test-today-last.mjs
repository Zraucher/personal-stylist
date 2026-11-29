import test from "node:test";
import assert from "node:assert/strict";
import { parseLast } from "../src/lib/today/last.ts";

test("reads a stored Today choice", () => {
  assert.deepEqual(parseLast(JSON.stringify({ occasion: "casual", hours: ["evening", "morning"], indoorCold: true })), { occasion: "casual", hours: ["morning", "evening"], indoorCold: true });
  assert.deepEqual(parseLast(JSON.stringify({ occasion: "casual", hours: [] })), { occasion: "casual", hours: [], indoorCold: false });
});

test("drops missing, broken or stale choices", () => {
  for (const raw of [null, "", "{", "null", "[]", JSON.stringify({ occasion: "gone", hours: [] }), JSON.stringify({ occasion: "casual" })]) assert.equal(parseLast(raw), null, String(raw));
  assert.deepEqual(parseLast(JSON.stringify({ occasion: "casual", hours: ["noon", "midday", 3] })).hours, ["midday"]);
});
