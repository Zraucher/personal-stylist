import { test } from "node:test";
import assert from "node:assert/strict";
import { MAX_VIEW_PIECES, tryOnPath, tryOnPrompt, tryOnSteps } from "../src/lib/tryon/steps.ts";

const p = (id, category, image_path = `${id}.jpg`, subcategory = null) => ({ id, category, subcategory, image_path });

test("the whole outfit goes in one call: shoes, bag and accessories too", () => {
  const s = tryOnSteps([p("shoe", "shoes"), p("coat", "outerwear"), p("tee", "top"), p("jeans", "bottom"), p("bag", "bag"), p("belt", "accessory"), p("hat", "accessory")]);
  assert.deepEqual(s.map((x) => x.slot), ["shoes", "outer", "top", "bottom", "bag", "extra", "extra"]);
});

test("a dress replaces top and bottom; one per slot; an outfit with no photos at all has nothing to try on", () => {
  assert.deepEqual(tryOnSteps([p("tee", "top"), p("dress", "dress"), p("jeans", "bottom")]), [{ path: "dress.jpg", slot: "dress" }]);
  assert.deepEqual(tryOnSteps([p("t1", "top"), p("t2", "top")]).map((x) => x.path), ["t1.jpg"]);
  assert.deepEqual(tryOnSteps([p("coat", "outerwear", null)]), []);
});

test("a piece without a photo is described, and never takes an image number", () => {
  const s = tryOnSteps([{ ...p("c", "bottom", null, "chinos"), name: "Chinos", colors: [{ name: "navy" }] }, p("tee", "top"), p("shoe", "shoes")]);
  assert.deepEqual(s.map((x) => x.slot), ["top", "shoes", "bottom"]);
  assert.equal(s[2].text, "navy Chinos");
  const prompt = tryOnPrompt(s);
  assert.match(prompt, /Image 2: the top\. Image 3: the shoes\. No image for the bottoms: use plain "navy Chinos"\./);
  assert.equal(tryOnSteps([{ ...p("c", "bottom", null), name: "Navy chinos", colors: [{ name: "navy" }] }, p("tee", "top")])[1].text, "Navy chinos");
  assert.deepEqual(tryOnSteps([p("t1", "top", null), p("t2", "top")]).map((x) => x.path), ["t2.jpg"]);
  assert.notEqual(tryOnPath("u", "b", s), tryOnPath("u", "b", s.map((x) => (x.text ? { ...x, text: "grey Chinos" } : x))));
});

test("a hoodie or overshirt goes over the top, under a jacket, and is the top when worn alone", () => {
  const slots = (...x) => tryOnSteps(x).map((s) => s.slot);
  const tee = p("tee", "top");
  const hoodie = p("hoodie", "layer", undefined, "hoodie");
  const overshirt = p("over", "top", undefined, "overshirt");
  const coat = p("coat", "outerwear", undefined, "coat");
  assert.deepEqual(slots(tee, hoodie), ["top", "layer"]);
  assert.deepEqual(slots(overshirt, tee), ["layer", "top"]);
  assert.deepEqual(slots(tee, hoodie, coat), ["top", "layer", "outer"]);
  assert.deepEqual(slots(p("dress", "dress"), overshirt), ["dress", "layer"]);
  assert.deepEqual(slots(hoodie, coat), ["top", "outer"]);
  assert.deepEqual(slots(hoodie, overshirt), ["top", "layer"]);
  assert.match(tryOnPrompt(tryOnSteps([tee, hoodie])), /Image 3: the layer, worn over the top/);
});

test("caps at 9 pieces (10 images with the body photo) and drops accessories first", () => {
  const s = tryOnSteps([...Array.from({ length: 20 }, (_, i) => p(`x${i}`, "accessory")), p("shoe", "shoes")]);
  assert.equal(s.length, 9);
  assert.equal(s[0].slot, "shoes");
});

test("prompt numbers the images after the body photo", () => {
  const prompt = tryOnPrompt(tryOnSteps([p("jeans", "bottom"), p("shoe", "shoes")]));
  assert.match(prompt, /Image 1 is the person/);
  assert.match(prompt, /Image 2: the bottoms\. Image 3: the shoes\./);
});

test("a side or back view keeps its angle and matches the front picture, sent last", () => {
  const s = tryOnSteps([p("tee", "top"), { ...p("c", "bottom", null), name: "Chinos" }, p("shoe", "shoes")]);
  const side = tryOnPrompt(s, "side");
  assert.match(side, /Image 1 is taken from the side/);
  assert.match(side, /Image 4 shows the same person already wearing this outfit from the front/);
  assert.doesNotMatch(side, /Show the back/);
  assert.match(tryOnPrompt(s, "back"), /from behind.*Show the back of every piece/);
  assert.doesNotMatch(tryOnPrompt(s), /from the front|from behind/);
  assert.equal(MAX_VIEW_PIECES + 2, 10); // body, pieces and the front picture: the model's limit
});

test("cache path is stable, per user, and changes with the pieces", () => {
  const a = tryOnSteps([p("tee", "top")]);
  const b = tryOnSteps([p("jeans", "bottom")]);
  assert.equal(tryOnPath("u1", "u1/profile/x.jpg", a), tryOnPath("u1", "u1/profile/x.jpg", a));
  assert.notEqual(tryOnPath("u1", "u1/profile/x.jpg", a), tryOnPath("u1", "u1/profile/x.jpg", b));
  assert.ok(tryOnPath("u1", "u1/profile/x.jpg", a).startsWith("u1/tryon/"));
});

test("sends the original photo when the piece has our cut-out", () => {
  assert.deepEqual(tryOnSteps([p("tee", "top", "u/a.jpg.cutout.webp")]), [{ path: "u/a.jpg", slot: "top" }]);
});
