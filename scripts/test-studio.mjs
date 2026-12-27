import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

// run.ts uses the app's "@/" imports and the server's database client, so point those at the source and a small fake.
const SRC = new URL("../src/", import.meta.url);
const stub = (code) => ({ url: "data:text/javascript," + encodeURIComponent(code), shortCircuit: true });
registerHooks({
  resolve(spec, ctx, next) {
    if (spec === "server-only") return stub("");
    if (spec === "@/lib/supabase/admin") return stub("export const createAdminClient = () => globalThis.fakeDb;");
    if (spec === "@/lib/supabase/server") return stub("export const createClient = () => { throw new Error('no session here'); };");
    const base = spec.startsWith("@/") ? SRC : spec.startsWith("./") && ctx.parentURL?.includes("/src/") ? ctx.parentURL : null;
    const url = base && new URL((spec.startsWith("@/") ? spec.slice(2) : spec) + ".ts", base);
    return url && existsSync(fileURLToPath(url)) ? next(url.href, ctx) : next(spec, ctx);
  },
});
const { ANGLE_SLOTS, pickRefs, studioPrompt, TURNED } = await import("../src/lib/studio/angles.ts");
const { look, submit } = await import("../src/lib/studio/fal-queue.ts");
const { ALL_SLOT_IDS } = await import("../src/lib/profile/photo-slots.ts");
const { collect, openSet, pickFront, redo, REDOS_PER_SET, startFronts } = await import("../src/lib/studio/run.ts");

const ME = "user-1";
const read = (path, framing, facing, more = {}) => ({ path, framing, facing, clear: 3, newest: false, problem: null, ...more });

test("every angle fills a different real spot, and none takes Front 2", () => {
  const slots = Object.values(ANGLE_SLOTS);
  assert.equal(new Set(slots).size, 8);
  assert.ok(slots.every((s) => ALL_SLOT_IDS.includes(s)));
  assert.ok(!slots.includes("full_front_2"));
});

test("prompts give directions by the picture's edge, never the person's left or right", () => {
  for (const a of Object.keys(ANGLE_SLOTS)) for (const s of ["body", "face", "angle"]) assert.doesNotMatch(studioPrompt(s, a), /(their|his|her) (left|right)/i);
  assert.match(studioPrompt("angle", "090"), /RIGHT EDGE/);
  assert.match(studioPrompt("angle", "270"), /LEFT EDGE/);
});

test("references: best body first, newest face second, problems left out, 5 at most", () => {
  const got = pickRefs([
    read("turned", "full", "three_quarter", { clear: 5 }),
    read("front", "full", "front", { clear: 2 }),
    read("old-face", "face", "front", { clear: 5 }),
    read("new-face", "face", "front", { clear: 2, newest: true }),
    read("blurry", "face", "front", { clear: 5, problem: "blurry" }),
    read("side", "full", "side", { clear: 1 }),
    read("back", "full", "back", { clear: 1 }),
  ]);
  assert.deepEqual(got, { photos: ["front", "new-face", "side", "back", "old-face"], faces: ["new-face", "old-face"] });
  assert.equal(pickRefs([read("a", "full", "front")]), null);
  assert.equal(pickRefs([read("a", "face", "front"), read("b", "full", "back")]), null);
});

// --- fal and the database, faked -------------------------------------------------
const PNG = "data:image/png;base64,iVBORw0KGgo=";
let orders, jobs, tables, files;
const reply = (status, body) => new Response(typeof body === "string" ? body : JSON.stringify(body), { status });
globalThis.fetch = async (url, init) => {
  if (init?.method === "POST") {
    orders.push({ url, headers: init.headers, ...JSON.parse(init.body) });
    const id = `https://queue.fal.run/x/requests/${orders.length}`;
    jobs[id] ??= "ok";
    return reply(200, { response_url: id });
  }
  const id = url.replace(/\/status$/, "");
  if (jobs[id] === "gone") return reply(404, {});
  if (url.endsWith("/status")) return reply(200, { status: jobs[id] === "running" ? "IN_PROGRESS" : "COMPLETED" });
  if (jobs[id] === "refused") return reply(422, { detail: "no" });
  if (jobs[id] === "broken") return reply(500, "oops");
  return reply(200, { images: [{ url: PNG }] });
};

function query(name) {
  const where = [];
  let op = "select", payload, head = false;
  const run = () => {
    const rows = (tables[name] ??= []);
    if (op === "insert") {
      const fresh = [payload].flat().map((r) => ({ id: `${name}-${rows.length}-${Math.random()}`, status: name === "photo_sets" ? "checking" : "sending", usd: 0, since: new Date().toISOString(), ...r }));
      const clash = fresh.some((f) => rows.some((r) => (name === "photo_sets" ? r.user_id === f.user_id && ["checking", "front", "angles", "review"].includes(r.status) : r.set_id === f.set_id && r.angle === f.angle && r.attempt === f.attempt)));
      if (clash) return { data: null, error: { message: "duplicate key" } };
      rows.push(...fresh);
      return { data: structuredClone(fresh), error: null };
    }
    const hit = rows.filter((r) => where.every((w) => w(r)));
    if (op === "update") hit.forEach((r) => Object.assign(r, payload));
    return { data: head ? null : structuredClone(hit), count: hit.length, error: null };
  };
  const q = {
    select: (_, o) => ((head = !!o?.head), q),
    insert: (p) => ((op = "insert"), (payload = p), q),
    update: (p) => ((op = "update"), (payload = p), q),
    eq: (k, v) => (where.push((r) => r[k] === v), q),
    neq: (k, v) => (where.push((r) => r[k] !== v), q),
    gte: (k, v) => (where.push((r) => r[k] >= v), q),
    in: (k, v) => (where.push((r) => v.includes(r[k])), q),
    maybeSingle: async () => { const r = run(); return { ...r, data: r.data?.[0] ?? null }; },
    then: (ok, bad) => Promise.resolve().then(run).then(ok, bad),
  };
  return q;
}
const db = (globalThis.fakeDb = {
  from: query,
  rpc: async (_, { amount }) => (tables.spend.push(amount), { error: null }),
  storage: { from: () => ({ createSignedUrl: async (p) => ({ data: { signedUrl: `signed:${p}` } }), upload: async (p) => (files.push(p), { error: null }) }) },
});
beforeEach(() => {
  process.env.FAL_KEY = "k";
  [orders, jobs, tables, files] = [[], {}, { spend: [] }, []];
});
const total = () => Math.round(tables.spend.reduce((a, b) => a + b, 0) * 100) / 100;
const age = (row, minutes) => (row.since = new Date(Date.now() - minutes * 60_000).toISOString());
const shots = () => tables.photo_set_shots;
async function started() {
  const id = await openSet(db, ME, 1);
  const at = `${ME}/studio/${id}/`;
  assert.deepEqual(await startFronts(db, ME, id, [read(at + "body.jpg", "full", "front"), read(at + "face.jpg", "face", "front", { newest: true })]), { ok: true });
  return id;
}
async function reviewed() {
  const id = await started();
  await collect(db, ME, id);
  await collect(db, ME, id);
  assert.deepEqual(await pickFront(db, ME, id, shots()[0].id), { ok: true });
  assert.equal((await collect(db, ME, id)).status, "review");
  return id;
}

test("fal is told not to store the photos, and a reply can't send our key elsewhere", async () => {
  await submit("k", "body", "p", ["u"]);
  assert.equal(orders[0].headers["X-Fal-Store-IO"], "0");
  assert.equal(orders[0].sync_mode, true);
  const real = globalThis.fetch;
  globalThis.fetch = async () => reply(200, { response_url: "https://evil.example/1" });
  assert.equal(await submit("k", "body", "p", ["u"]), null);
  globalThis.fetch = real;
});

test("queue answers: running, refused, fal's own error, expired", async () => {
  const at = (s) => ((jobs[`https://queue.fal.run/${s}`] = s), look("k", `https://queue.fal.run/${s}`));
  assert.deepEqual(await at("running"), { state: "waiting" });
  assert.deepEqual(await at("refused"), { state: "failed", charged: true });
  assert.deepEqual(await at("broken"), { state: "failed", charged: false });
  assert.deepEqual(await at("gone"), { state: "failed", charged: true });
  assert.equal((await at("ok")).state, "done");
});

test("a whole set: two fronts with corrected faces, then 7 angles from the picked one", async () => {
  const id = await reviewed();
  assert.equal(orders.length, 4 + 7);
  assert.equal(shots().filter((s) => s.status === "ready").length, 9);
  assert.ok(orders.slice(4).every((o) => o.image_urls[0] === `signed:${ME}/studio/${id}/000-1-face.png`));
  assert.deepEqual(TURNED.filter((a) => !files.some((f) => f.endsWith(`${a}-1-angle.png`))), []);
  assert.equal(total(), 0.87);
});

test("many collectors at once save and charge each picture once", async () => {
  const id = await started();
  await Promise.all([1, 2, 3, 4].map(() => collect(db, ME, id)));
  await Promise.all([1, 2, 3, 4].map(() => collect(db, ME, id)));
  assert.equal(orders.length, 4);
  assert.equal(files.length, 4);
  assert.equal(total(), 0.38);
});

test("double taps order nothing twice", async () => {
  const id = await started();
  await collect(db, ME, id);
  await collect(db, ME, id);
  const picks = await Promise.all([pickFront(db, ME, id, shots()[0].id), pickFront(db, ME, id, shots()[1].id)]);
  assert.equal(picks.filter((r) => r.ok).length, 1);
  assert.equal(orders.length, 4 + 7);
  await collect(db, ME, id);
  await Promise.all([redo(db, ME, id, "090"), redo(db, ME, id, "090")]);
  assert.equal(orders.length, 4 + 7 + 1);
});

test("only the owner can touch a set, and only with photos from that set", async () => {
  const id = await openSet(db, ME, 1);
  const theirs = [read("user-2/studio/x/a.jpg", "full", "front"), read("user-2/studio/x/b.jpg", "face", "front")];
  assert.equal((await startFronts(db, ME, id, theirs)).ok, false);
  assert.equal((await startFronts(db, "user-2", id, theirs)).ok, false);
  assert.equal(await collect(db, "user-2", id), null);
  assert.equal(orders.length, 0);
});

test("when both fronts fail the set fails, and it doesn't use up the month", async () => {
  for (const status of ["applied", "failed", "failed"]) (tables.photo_sets ??= []).push({ id: status + Math.random(), user_id: ME, status, started_at: new Date().toISOString() });
  const id = await started();
  jobs["https://queue.fal.run/x/requests/1"] = jobs["https://queue.fal.run/x/requests/2"] = "broken";
  assert.equal((await collect(db, ME, id)).status, "failed");
  assert.equal(total(), 0);
  tables.photo_sets.push({ id: "second", user_id: ME, status: "discarded", started_at: new Date().toISOString() });
  const next = await openSet(db, ME, 1);
  const at = `${ME}/studio/${next}/`;
  const r = await startFronts(db, ME, next, [read(at + "a", "full", "front"), read(at + "b", "face", "front")]);
  assert.match(r.error, /every 30 days/);
});

test("the daily cap stops a set before anything is ordered", async () => {
  tables.ai_spend = [{ user_id: ME, day: new Date().toISOString().slice(0, 10), usd: 20 }];
  const id = await openSet(db, ME, 1);
  const at = `${ME}/studio/${id}/`;
  assert.match((await startFronts(db, ME, id, [read(at + "a", "full", "front"), read(at + "b", "face", "front")])).error, /allowance/);
  assert.equal(orders.length, 0);
});

test("redos: face only starts from the finished picture, the limit holds, failures are free", async () => {
  const id = await reviewed();
  assert.deepEqual(await redo(db, ME, id, "045", true), { ok: true });
  assert.match(orders.at(-1).url, /gpt-image/);
  assert.equal(orders.at(-1).image_urls[0], `signed:${ME}/studio/${id}/045-1-angle.png`);
  await collect(db, ME, id);
  jobs[`https://queue.fal.run/x/requests/${orders.length + 1}`] = "broken";
  await redo(db, ME, id, "045");
  await collect(db, ME, id);
  for (let i = 1; i < REDOS_PER_SET; i++) {
    assert.deepEqual(await redo(db, ME, id, "045"), { ok: true });
    await collect(db, ME, id);
  }
  assert.match((await redo(db, ME, id, "045")).error, /all 10 redos/);
  assert.equal((await redo(db, ME, id, "000")).ok, false);
});

test("a server that stopped partway doesn't leave a set stuck", async () => {
  const id = await started();
  jobs["https://queue.fal.run/x/requests/1"] = "running";
  assert.equal((await collect(db, ME, id)).working, true);
  age(shots()[0], 11);
  Object.assign(shots()[1], { status: "sending", job_url: null });
  age(shots()[1], 3);
  assert.equal((await collect(db, ME, id)).status, "failed");

  tables.photo_set_shots = [];
  const lost = await openSet(db, ME, 1);
  const row = tables.photo_sets.find((s) => s.id === lost);
  row.status = "angles";
  assert.equal((await collect(db, ME, lost)).status, "angles");
  age(row, 3);
  assert.equal((await collect(db, ME, lost)).status, "review");
});
