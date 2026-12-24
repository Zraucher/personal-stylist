import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { higgsfieldEdit } from "../src/lib/tryon/higgsfield.ts";

const real = globalThis.fetch;
afterEach(() => { globalThis.fetch = real; });
/** Answers each call with the next [status, body]; repeats the last. */
const answers = (...list) => {
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url, init });
    const [status, body] = list[Math.min(calls.length, list.length) - 1];
    return new Response(JSON.stringify(body), { status });
  };
  return calls;
};
const queued = [200, { status: "queued", request_id: "r1" }];
const run = (wait = 1000) => higgsfieldEdit("id:secret", "dress them", ["https://a/1.jpg"], wait, 1);

test("sends the photos, waits, returns the picture", async () => {
  const calls = answers(queued, [200, { status: "in_progress" }], [500, {}], [200, { status: "completed", images: [{ url: "https://x/out.png" }] }]);
  assert.deepEqual(await run(), { url: "https://x/out.png", charged: true, detail: "completed" });
  assert.equal(calls[0].init.headers.Authorization, "Key id:secret");
  assert.deepEqual(JSON.parse(calls[0].init.body).image_urls, ["https://a/1.jpg"]);
  assert.equal(calls[1].url, "https://api.higgsfield.ai/requests/r1/status");
});

test("refused, failed and blocked pictures cost nothing", async () => {
  answers([403, { detail: "Insufficient balance" }]);
  assert.deepEqual(await run(), { url: null, charged: false, detail: 'submit 403 "Insufficient balance"' });
  for (const status of ["failed", "nsfw", "canceled"]) {
    answers(queued, [200, { status }]);
    assert.equal((await run()).charged, false);
  }
});

test("a picture still running when we stop waiting counts as spent", async () => {
  answers(queued, [200, { status: "in_progress" }]);
  const r = await run(30);
  assert.equal(r.url, null);
  assert.equal(r.charged, true);
});
