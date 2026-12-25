import assert from "node:assert/strict";
import test from "node:test";
import { z } from "zod";
import { choices, formatHeight, splitHeight } from "../src/lib/profile/height.ts";
import { issueText, tag } from "../src/lib/profile/limits.ts";

test("height splits into feet and inches and back", () => {
  assert.deepEqual(splitHeight(70), { ft: 5, inch: 10 });
  assert.deepEqual(splitHeight(72), { ft: 6, inch: 0 });
  assert.equal(formatHeight(70.5), "5 ft 10.5 in");
  for (const h of [0, 59.75, 70.5, 178]) {
    const { ft, inch } = splitHeight(h);
    assert.equal(ft * 12 + inch, h);
  }
});

test("an unusual saved height stays selectable", () => {
  assert.deepEqual(choices([4, 5, 6, 7], 14), [4, 5, 6, 7, 14]);
  assert.deepEqual(choices([9, 10, 11], 10.5), [9, 10, 10.5, 11]);
  assert.deepEqual(choices([4, 5], undefined), [4, 5]);
});

test("a phrase saves; one that is too long gets a readable message", () => {
  const Form = z.object({ fabrics_avoid: z.array(z.object({ name: tag })), loves: z.array(tag).max(2) });
  assert.ok(Form.safeParse({ fabrics_avoid: [], loves: ["x".repeat(92)] }).success);
  const fail = (v) => issueText(Form.safeParse(v).error);
  assert.equal(fail({ fabrics_avoid: [{ name: "x".repeat(201) }], loves: [] }), "Fabrics avoid: keep each entry to 200 characters or fewer.");
  assert.equal(fail({ fabrics_avoid: [], loves: ["a", "b", "c"] }), "Loves: keep it to 2 entries or fewer.");
});
