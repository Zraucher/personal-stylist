// Run: node --test scripts/test-basics.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { matchBasic } from "../src/lib/closet/basics.ts";

const none = new Set();
const piece = (category, subcategory, color) => ({ category, subcategory, colors: color ? [{ name: color }] : [] });

test("a black tee fills the black tee basic, not the white one", () => {
  assert.equal(matchBasic(piece("top", "tee", "Black"), "womens", none)?.id, "w-black-tee");
  assert.equal(matchBasic(piece("top", "tee", "off white"), "mens", none)?.id, "m-white-tee");
});
test("a basic with no set color takes any color", () => {
  assert.equal(matchBasic(piece("top", "cardigan", "olive"), "womens", none)?.id, "w-cardigan");
});
test("no match: wrong color, wrong kind, missing tags, or already filled", () => {
  assert.equal(matchBasic(piece("top", "tee", "red"), "womens", none), null);
  assert.equal(matchBasic(piece("top", "bodysuit", "black"), "womens", none), null);
  assert.equal(matchBasic(piece(null, null, "black"), "womens", none), null);
  assert.equal(matchBasic(piece("top", "tee", "black"), "womens", new Set(["w-black-tee"])), null);
});
test("presentation picks the list; both looks at both", () => {
  assert.equal(matchBasic(piece("top", "henley", "grey"), "womens", none), null);
  assert.equal(matchBasic(piece("top", "henley", "grey"), "both", none)?.id, "m-henley");
});
