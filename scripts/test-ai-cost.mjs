import test from "node:test";
import assert from "node:assert/strict";
import { AI_DAILY_USD, callCost, limitMessage } from "../src/lib/ai/cost.ts";

const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} != ${b}`);

test("prices a call by model", () => {
  close(callCost("claude-opus-5-5", { input_tokens: 1_000_000, output_tokens: 0 }), 4);
  close(callCost("claude-sonnet-5-5", { input_tokens: 0, output_tokens: 1_000_000 }), 10);
  close(callCost("claude-haiku-5-5", { input_tokens: 2000, output_tokens: 1000 }), 0.0007);
});

test("counts cache tokens and never prices an unknown model low", () => {
  close(callCost("claude-opus-5-5", { input_tokens: 0, output_tokens: 0, cache_creation_input_tokens: 1_000_000, cache_read_input_tokens: 1_000_000 }), 4 * 1.35);
  close(callCost("mystery-model", { input_tokens: 1_000_000, output_tokens: 0 }), 4);
});

test("a typical Opus tagging call is far below the daily cap", () => {
  // Image plus prompt in, a full answer out: a few cents, so the cap means hundreds of calls.
  assert.ok(callCost("claude-opus-5-5", { input_tokens: 3000, output_tokens: 4000 }) < 0.1);
  assert.equal(AI_DAILY_USD, 20);
});

test("the cap message counts hours to midnight UTC", () => {
  assert.match(limitMessage(new Date("2026-12-05T21:30:00Z")), /about 3 hours/);
  assert.match(limitMessage(new Date("2026-12-05T23:40:00Z")), /under an hour/);
  assert.match(limitMessage(new Date("2026-12-05T00:00:00Z")), /about 24 hours/);
});
