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
    if (spec === "@/lib/ai/claude") return stub("export const MODELS = {}; export const blobToImage = async (b) => b; export const structured = (o) => globalThis.claude(o);");
    if (spec === "@/lib/supabase/server") return stub("export const createClient = () => { throw new Error('no session here'); };");
    const base = spec.startsWith("@/") ? SRC : spec.startsWith("./") && ctx.parentURL?.includes("/src/") ? ctx.parentURL : null;
    const url = base && new URL((spec.startsWith("@/") ? spec.slice(2) : spec) + ".ts", base);
    return url && existsSync(fileURLToPath(url)) ? next(url.href, ctx) : next(spec, ctx);
  },
});
const { aidSpot, ANGLE_SLOTS, HEARING, pickRefs, studioPrompt, TURNED } = await import("../src/lib/studio/angles.ts");
const { look, submit } = await import("../src/lib/studio/fal-queue.ts");
const { ALL_SLOT_IDS } = await import("../src/lib/profile/photo-slots.ts");
const { asReal, guesses, looksComputerMade, needs, toChecked } = await import("../src/lib/studio/readings.ts");
const { samePhoto } = await import("../src/lib/studio/same-photo.ts");
const { checkPhotos, CHECKS_PER_DAY, currentSet, discard, dropped, markNewest, markReal, removePhoto, studioOpen } = await import("../src/lib/studio/photos.ts");
const { collect, openSet, pickFront, redo, startFronts, viewSet } = await import("../src/lib/studio/run.ts");
const { checkText, finding, REDOS_PER_SET, spotChanges } = await import("../src/lib/studio/result.ts");
const { saveToProfile } = await import("../src/lib/studio/save.ts");
const { deleteOldSets } = await import("../src/lib/studio/cleanup.ts");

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

test("turned pictures never name worn items, which makes them appear", () => {
  for (const a of TURNED) assert.doesNotMatch(studioPrompt("angle", a), /glasses|hearing|head covering|prosthetic/i);
  assert.match(studioPrompt("body", "000"), /Keep any glasses.*hearing aid/);
  assert.equal(finding({ issue: "worn" }).wrong, null);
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
let orders, jobs, tables, files, stored;
// The storage folder: path -> the time it was last written.
const drops = {
  list: async (dir) => ({ error: null, data: Object.entries(stored).filter(([p]) => p.startsWith(dir + "/") && !p.slice(dir.length + 1).includes("/")).map(([p, updated_at]) => ({ id: p, name: p.slice(dir.length + 1), updated_at })) }),
  download: async (p) => ({ data: p in stored ? p : null }),
  remove: async (ps) => (ps.forEach((p) => delete stored[p]), { error: null }),
};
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
      const fresh = [payload].flat().map((r) => ({ id: `${name}-${rows.length}-${Math.random()}`, status: name === "photo_sets" ? "checking" : "sending", usd: 0, problem: null, auto: false, since: new Date().toISOString(), ...r }));
      const clash = fresh.some((f) => rows.some((r) => (name === "photo_sets" ? r.user_id === f.user_id && ["checking", "front", "angles", "review"].includes(r.status) : r.set_id === f.set_id && r.angle === f.angle && r.attempt === f.attempt)));
      if (clash) return { data: null, error: { message: "duplicate key" } };
      rows.push(...fresh);
      return { data: structuredClone(fresh), error: null };
    }
    if (op === "upsert") {
      for (const p of payload) {
        const had = rows.find((r) => r.user_id === p.user_id && r.slot === p.slot);
        if (had) Object.assign(had, p);
        else rows.push({ ...p });
      }
      return { data: null, error: null };
    }
    const hit = rows.filter((r) => where.every((w) => w(r)));
    if (op === "update") hit.forEach((r) => Object.assign(r, payload));
    return { data: head ? null : structuredClone(hit), count: hit.length, error: null };
  };
  const q = {
    select: (_, o) => ((head = !!o?.head), q),
    insert: (p) => ((op = "insert"), (payload = p), q),
    update: (p) => ((op = "update"), (payload = p), q),
    upsert: (p) => ((op = "upsert"), (payload = p), q),
    lt: (k, v) => (where.push((r) => r[k] < v), q),
    limit: () => q,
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
  rpc: async (name, { amount, n, daily_max }) => {
    if (name !== "claim_photo_checks") return tables.spend.push(amount), { error: null };
    if (tables.checked + n > daily_max) return { data: false, error: null };
    tables.checked += n;
    return { data: true, error: null };
  },
  storage: { from: () => ({ createSignedUrl: async (p) => ({ data: { signedUrl: `signed:${p}` } }), upload: async (p) => (files.push(p), (stored[p] = "t"), { error: null }), ...drops }) },
});
beforeEach(() => {
  process.env.FAL_KEY = "k";
  [orders, jobs, tables, files, stored] = [[], {}, { spend: [], checked: 0 }, [], {}];
  globalThis.claude = async () => ({ issue: "none" });
});
const total = () => Math.round(tables.spend.reduce((a, b) => a + b, 0) * 100) / 100;
const age = (row, minutes) => (row.since = new Date(Date.now() - minutes * 60_000).toISOString());
const shots = () => tables.photo_set_shots;
async function started() {
  const id = await openSet(db, ME, 1);
  const at = `${ME}/studio/${id}/`;
  stored[at + "face.jpg"] = "t";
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

test("when both fronts fail the person is back at their photos, it doesn't use up the month, and they can start again", async () => {
  for (const status of ["applied", "failed", "failed"]) (tables.photo_sets ??= []).push({ id: status + Math.random(), user_id: ME, status, started_at: new Date().toISOString() });
  const id = await started();
  jobs["https://queue.fal.run/x/requests/1"] = jobs["https://queue.fal.run/x/requests/2"] = "broken";
  assert.equal((await collect(db, ME, id)).status, "checking");
  assert.equal(total(), 0);
  const at = `${ME}/studio/${id}/`;
  const again = [read(at + "a", "full", "front"), read(at + "b", "face", "front")];
  assert.deepEqual(await startFronts(db, ME, id, again), { ok: true });
  assert.equal(orders.length, 4);
  // The old failures don't count against the new start.
  assert.deepEqual((await viewSet(db, ME, id)).fronts.map((f) => f.making), [true, true]);
  assert.equal((await collect(db, ME, id)).status, "front");
  tables.photo_sets.find((s) => s.id === id).status = "discarded";
  const next = await openSet(db, ME, 1);
  const r = await startFronts(db, ME, next, again.map((p) => ({ ...p, path: p.path.replace(id, next) })));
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
  assert.deepEqual(await redo(db, ME, id, "045", "face"), { ok: true });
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
  assert.equal((await collect(db, ME, id)).status, "checking");

  tables.photo_sets = [];
  tables.photo_set_shots = [];
  const lost = await openSet(db, ME, 1);
  const row = tables.photo_sets.find((s) => s.id === lost);
  row.status = "angles";
  assert.equal((await collect(db, ME, lost)).status, "angles");
  age(row, 3);
  assert.equal((await collect(db, ME, lost)).status, "review");
});

test("a turned picture that fails its check is made once more for free, then shown with what looks wrong", async () => {
  const id = await started();
  await collect(db, ME, id);
  await collect(db, ME, id);
  await pickFront(db, ME, id, shots()[0].id);
  globalThis.claude = async (o) => ({ issue: o.text.includes("directly behind") ? "wrong_angle" : "none" });
  // Two tabs looking at once still order one extra.
  await Promise.all([collect(db, ME, id), collect(db, ME, id)]);
  assert.equal(orders.length, 4 + 7 + 1);
  assert.match(orders.at(-1).prompt, /follow the direction exactly/);
  let view = await viewSet(db, ME, id);
  assert.equal(view.status, "angles");
  assert.equal(view.angles.find((a) => a.angle === "180").making, true);
  assert.equal((await collect(db, ME, id)).status, "review");
  view = await viewSet(db, ME, id);
  assert.match(view.angles.find((a) => a.angle === "180").problem, /turned the wrong way/);
  assert.equal(view.angles.filter((a) => a.path).length, 8);
  assert.equal(view.redosLeft, REDOS_PER_SET);
  assert.equal(orders.length, 4 + 7 + 1);
});

test("a check that breaks or never comes back still shows the picture", async () => {
  const id = await started();
  await collect(db, ME, id);
  globalThis.claude = async () => { throw new Error("no credit"); };
  await collect(db, ME, id);
  assert.deepEqual(shots().map((s) => [s.status, s.problem]), [["ready", null], ["ready", null]]);
  shots()[0].status = "checking";
  assert.equal((await collect(db, ME, id)).working, true);
  age(shots()[0], 3);
  assert.equal((await collect(db, ME, id)).working, false);
  assert.equal(shots()[0].status, "ready");
});

test("the page shows the last good picture while a redo is made or after it failed, and what's missing", async () => {
  const id = await reviewed();
  jobs[`https://queue.fal.run/x/requests/${orders.length + 1}`] = "broken";
  await redo(db, ME, id, "090", "pose");
  const side = async () => (await viewSet(db, ME, id)).angles.find((a) => a.angle === "090");
  assert.deepEqual([(await side()).making, !!(await side()).path], [true, true]);
  await collect(db, ME, id);
  assert.deepEqual([(await side()).making, (await side()).failed, !!(await side()).path], [false, true, true]);
  tables.photo_set_shots = shots().filter((s) => s.angle !== "090");
  const view = await viewSet(db, ME, id);
  assert.equal(view.working, false);
  assert.deepEqual([(await side()).failed, (await side()).path], [true, null]);
});

test("a wrong face from behind makes a new picture, because there is no face to correct", async () => {
  const id = await reviewed();
  await redo(db, ME, id, "180", "hair");
  assert.match(orders.at(-1).url, /seedream/);
  assert.match(orders.at(-1).prompt, /hair wrong/);
});

// --- the photo check -------------------------------------------------------------
const seen = (photo, more = {}) => ({ photo, people: "one", child_or_teen: false, framing: "face", facing: "front", clear: 4, issue: "none", ...more });
async function dropIn(...names) {
  const id = await openSet(db, ME, 1);
  const at = (n) => `${ME}/studio/${id}/in/${n}`;
  for (const n of names) stored[at(n)] = "t1";
  return { id, at };
}

test("each problem gets its own plain message", () => {
  const say = (more) => toChecked(seen(1, more), "p", "t").problem;
  assert.equal(say({}), null);
  assert.match(say({ people: "several", issue: "blurry" }), /Someone else/);
  assert.match(say({ people: "none" }), /can't see a person/);
  assert.match(say({ people: "several", issue: "collage" }), /several pictures in one/);
  assert.match(say({ issue: "computer_made" }), /real photo/);
  assert.match(say({ issue: "blurry" }), /blurry/);
  assert.match(say({ issue: "face_covered" }), /sunglasses/);
});

test("what's still needed: a full body, a face, four good photos, and which face is current", () => {
  assert.equal(needs([]).length, 2);
  const body = read("b", "full", "front"), face = read("f", "face", "front");
  assert.match(needs([body, face])[0], /2 more/);
  assert.match(needs([body, face, read("s", "full", "side"), { ...face, problem: "blurry" }])[0], /One more/);
  assert.deepEqual(needs([body, face, read("s", "full", "side"), read("k", "full", "back")]), []);
  const two = [body, face, read("f2", "waist_up", "front"), read("s", "full", "side")];
  assert.match(needs(two)[0], /Looks like me now/);
  assert.deepEqual(needs(two.map((r) => ({ ...r, newest: r.path === "f2" }))), []);
  assert.deepEqual(guesses(two), ["back"]);
});

test("only new or changed photos are checked, and removing one keeps the rest", async () => {
  const { id, at } = await dropIn("a.jpg", "b.jpg");
  const asked = [];
  globalThis.claude = async (o) => (asked.push(o.images), { photos: o.images.map((_, i) => seen(i + 1)) });
  assert.equal(await checkPhotos(db, ME, id), "ok");
  assert.equal(await checkPhotos(db, ME, id), "ok");
  assert.equal(await markNewest(db, ME, id, at("b.jpg")), true);
  stored[at("a.jpg")] = "t2";
  stored[at("c.jpg")] = "t1";
  assert.equal(await checkPhotos(db, ME, id), "ok");
  assert.deepEqual(asked, [[at("a.jpg"), at("b.jpg")], [at("a.jpg"), at("c.jpg")]]);
  assert.equal(await removePhoto(db, ME, id, at("a.jpg")), true);
  assert.equal(await removePhoto(db, ME, id, "user-2/studio/x/in/a.jpg"), false);
  assert.deepEqual((await dropped(db, ME, id)).map((p) => [p.path, p.reading.newest]), [[at("b.jpg"), true], [at("c.jpg"), false]]);
});

test("saying it's a real photo clears only the computer-made problem, and only on your own photo", async () => {
  const { id, at } = await dropIn("a.jpg", "b.jpg", "c.jpg");
  globalThis.claude = async () => ({ photos: [seen(1, { issue: "computer_made" }), seen(2, { issue: "computer_made", people: "several" }), seen(3, { issue: "blurry" })] });
  await checkPhotos(db, ME, id);
  assert.equal(await markReal(db, "user-2", id, at("a.jpg")), false);
  assert.equal(await markReal(db, ME, id, at("a.jpg")), true);
  assert.equal(await markReal(db, ME, id, at("b.jpg")), true);
  assert.equal(await markReal(db, ME, id, at("c.jpg")), false);
  const [a, b, c] = (await dropped(db, ME, id)).map((p) => p.reading.problem);
  assert.equal(a, null);
  assert.match(b, /Someone else/);
  assert.match(c, /blurry/);
  // Checked before this button existed: nothing else was noted.
  const old = toChecked(seen(1, { issue: "computer_made" }), "p", "t");
  delete old.ifReal;
  assert.ok(looksComputerMade(old));
  assert.equal(asReal(old).problem, null);
});

test("a re-saved copy is the same photo, another shot isn't", () => {
  const shot = Array.from({ length: 256 }, (_, i) => i);
  assert.ok(samePhoto(shot, shot.map((v, i) => v + (i % 2 ? 2 : -1))));
  assert.ok(!samePhoto(shot, shot.map((v) => v + 30)));
});

test("a photo Claude skipped stays unchecked", async () => {
  const { id } = await dropIn("a.jpg", "b.jpg");
  globalThis.claude = async () => ({ photos: [seen(2)] });
  assert.equal(await checkPhotos(db, ME, id), "failed");
  assert.deepEqual((await dropped(db, ME, id)).map((p) => !!p.reading), [false, true]);
});

test("a photo that looks under 18 closes the set and deletes every photo", async () => {
  const { id } = await dropIn("a.jpg", "b.jpg");
  globalThis.claude = async () => ({ photos: [seen(1), seen(2, { child_or_teen: true })] });
  assert.equal(await checkPhotos(db, ME, id), "minor");
  assert.deepEqual(stored, {});
  assert.equal(await currentSet(db, ME), null);
});

test("deleting a set removes photos and pictures, but not while pictures are being made or for someone else", async () => {
  const { id } = await dropIn("a.jpg");
  stored[`${ME}/studio/${id}/000-1-face.png`] = "t";
  stored[`${ME}/profile/keep.jpg`] = "t";
  assert.equal(await discard(db, "user-2", id), false);
  tables.photo_sets[0].status = "angles";
  assert.equal(await discard(db, ME, id), false);
  tables.photo_sets[0].status = "review";
  tables.photo_set_shots = [{ id: "s", set_id: id, status: "queued" }];
  assert.equal(await discard(db, ME, id), false);
  tables.photo_set_shots[0].status = "ready";
  assert.equal(await discard(db, ME, id), true);
  assert.deepEqual(Object.keys(stored), [`${ME}/profile/keep.jpg`]);
});

// --- saving to the Profile -------------------------------------------------------
const mine = (n) => `${ME}/profile/${n}.jpg`;
function onProfile(spots) {
  tables.profile_photos = Object.entries(spots).map(([slot, image_path]) => ({ user_id: ME, slot, image_path, source: "upload" }));
  for (const p of Object.values(spots)) stored[p] = "t";
}
const spot = (slot) => tables.profile_photos.find((p) => p.user_id === ME && p.slot === slot);
const shot = (angle) => shots().findLast((s) => s.angle === angle && s.status === "ready");

test("what saving does to the photos already there", () => {
  assert.deepEqual(spotChanges(["000", "180"], {}), { removed: [], movesFront: false });
  assert.deepEqual(spotChanges(["000", "180"], { full_front: "a", full_back: "b" }), { removed: ["full_back"], movesFront: true });
  assert.deepEqual(spotChanges(["000"], { full_front: "a", full_front_2: "b" }), { removed: ["full_front"], movesFront: false });
  assert.deepEqual(spotChanges(["180"], { full_front: "a" }), { removed: [], movesFront: false });
});

test("saving fills the spots, moves the old front, and deletes the set's files but no photo without its tick", async () => {
  const id = await reviewed();
  onProfile({ full_front: mine("front"), full_back: mine("back"), full_side: mine("side") });
  const front = shots().find((s) => s.image_path === tables.photo_sets[0].front_path);
  const use = [front.id, shot("180").id, shot("045").id];
  assert.match((await saveToProfile(db, ME, id, use, [])).error, /changed since/);
  assert.equal(spot("full_front").image_path, mine("front"));
  assert.ok(stored[mine("back")]);
  assert.deepEqual(await saveToProfile(db, ME, id, use, [mine("back")]), { ok: true });
  assert.deepEqual([spot("full_front").image_path, spot("full_front").source], [`${ME}/profile/${front.id}.png`, "made"]);
  assert.deepEqual([spot("full_front_2").image_path, spot("full_front_2").source], [mine("front"), "upload"]);
  assert.equal(spot("full_side").image_path, mine("side"));
  assert.deepEqual(Object.keys(stored).sort(), [mine("front"), mine("side"), ...use.map((u) => `${ME}/profile/${u}.png`)].sort());
  assert.equal(tables.photo_sets[0].status, "applied");
  assert.equal(await currentSet(db, ME), null);
});

test("saving again after it stopped partway finishes the job and asks nothing new", async () => {
  const id = await reviewed();
  onProfile({ full_front: mine("front") });
  const front = shots().find((s) => s.image_path === tables.photo_sets[0].front_path);
  const real = db.from;
  // The old front has moved, then the save itself breaks.
  db.from = (t) => { const q = real(t); if (t === "profile_photos") q.upsert = async () => ({ error: { message: "down" } }); return q; };
  assert.equal((await saveToProfile(db, ME, id, [front.id], [])).ok, false);
  db.from = real;
  assert.ok(stored[mine("front")]);
  assert.equal(tables.photo_sets[0].status, "review");
  assert.deepEqual(await saveToProfile(db, ME, id, [front.id], []), { ok: true });
  assert.equal(spot("full_front_2").image_path, mine("front"));
  assert.equal(spot("full_front").source, "made");
});

test("only finished pictures of your own set can be saved, one per spot, and only the front that was picked", async () => {
  const id = await reviewed();
  onProfile({});
  const bad = async (use, who = ME) => assert.equal((await saveToProfile(db, who, id, use, [])).ok, false);
  await bad([]);
  await bad(["nope"]);
  await bad([shot("180").id], "user-2");
  await bad([shots().find((s) => s.angle === "000" && s.image_path !== tables.photo_sets[0].front_path).id]);
  await redo(db, ME, id, "180");
  await bad([shot("090").id]);
  await collect(db, ME, id);
  await bad(shots().filter((s) => s.angle === "180").map((s) => s.id));
  assert.deepEqual(tables.profile_photos, []);
});

test("a Profile row pointing at someone else's file never gets that file deleted", async () => {
  const id = await reviewed();
  onProfile({ full_back: "user-2/profile/theirs.jpg" });
  assert.deepEqual((await viewSet(db, ME, id)).spots, {});
  assert.deepEqual(await saveToProfile(db, ME, id, [shot("180").id], []), { ok: true });
  assert.ok(stored["user-2/profile/theirs.jpg"]);
});

test("earlier tries stay available, and a head correction starts from the one on screen", async () => {
  const id = await reviewed();
  onProfile({});
  const first = shot("090");
  await redo(db, ME, id, "090");
  await collect(db, ME, id);
  const tile = (await viewSet(db, ME, id)).angles.find((a) => a.angle === "090");
  assert.deepEqual([tile.versions.length, tile.versions[0].id, tile.id], [2, first.id, shot("090").id]);
  await redo(db, ME, id, "090", "hair", first.id);
  assert.equal(orders.at(-1).image_urls[0], `signed:${first.image_path}`);
  await collect(db, ME, id);
  assert.deepEqual(await saveToProfile(db, ME, id, [first.id], []), { ok: true });
  assert.equal(spot("full_side").image_path, `${ME}/profile/${first.id}.png`);
});

test("the daily job deletes sets left alone for a week, not ones still in use", async () => {
  const id = await reviewed();
  const set = tables.photo_sets.find((s) => s.id === id);
  const days = (n) => n * 24 * 60;
  assert.equal(await deleteOldSets(db), 0);
  age(set, days(8));
  assert.equal(await deleteOldSets(db), 0); // Its pictures are newer: a redo yesterday, say.
  shots().forEach((s) => age(s, days(8)));
  Object.assign(shot("315"), { status: "queued", job_url: "https://queue.fal.run/old" });
  jobs["https://queue.fal.run/old"] = "gone";
  assert.equal(await deleteOldSets(db), 1);
  assert.equal(set.status, "discarded");
  assert.deepEqual(Object.keys(stored).filter((p) => p.includes(id)), []);
});

// --- opening it to others --------------------------------------------------------
test("a hearing aid is named only where it shows, and only for someone who wears one", () => {
  const where = (h) => TURNED.filter((a) => aidSpot(a, h)).sort().join();
  assert.deepEqual(HEARING.map(where), ["", "180,225,270,315", "045,090,135,180", "045,090,135,180,225,270,315"]);
  assert.match(aidSpot("180", "left"), /LEFT EDGE/); // From behind, their left is the picture's left.
  for (const a of TURNED)
    for (const h of HEARING) {
      const shows = !!aidSpot(a, h);
      for (const text of [studioPrompt("angle", a, null, h), studioPrompt("face", a, null, h), checkText(a, h)]) assert.equal(/hearing aid/.test(text), shows, `${a} ${h}`);
      assert.doesNotMatch(studioPrompt("angle", a, null, h), /(their|his|her) (left|right)/i);
    }
});

test("the hearing answer reaches the turned pictures and is gone when the set closes", async () => {
  const id = await openSet(db, ME, 1);
  const at = `${ME}/studio/${id}/`;
  stored[at + "face.jpg"] = "t";
  await startFronts(db, ME, id, [read(at + "body.jpg", "full", "front"), read(at + "face.jpg", "face", "front", { newest: true })], "left");
  await collect(db, ME, id);
  await collect(db, ME, id);
  const before = orders.length;
  await pickFront(db, ME, id, shots()[0].id);
  assert.equal(orders.slice(before).filter((o) => /hearing aid/.test(o.prompt)).length, 4);
  await collect(db, ME, id);
  assert.equal(await discard(db, ME, id), true);
  assert.equal(tables.photo_sets[0].refs, null);
});

test("photo checks stop at the daily limit before anything is paid for, even in a new set", async () => {
  const id = await openSet(db, ME, 1);
  stored[`${ME}/studio/${id}/in/a.jpg`] = "t";
  tables.checked = CHECKS_PER_DAY;
  let asked = 0;
  globalThis.claude = async () => (asked++, { photos: [] });
  assert.equal(await checkPhotos(db, ME, id), "daily_limit");
  assert.equal(asked, 0);
});

test("the studio is open to admins and the people on its list, nobody else", () => {
  const had = [process.env.ADMIN_EMAILS, process.env.STUDIO_EMAILS];
  process.env.ADMIN_EMAILS = "a@example.com";
  delete process.env.STUDIO_EMAILS;
  assert.deepEqual(["a@example.com", "b@example.com", "", null].map(studioOpen), [true, false, false, false]);
  process.env.STUDIO_EMAILS = "b@example.com, C@example.com";
  assert.deepEqual(["b@example.com", "c@example.com", "d@example.com"].map(studioOpen), [true, true, false]);
  ["ADMIN_EMAILS", "STUDIO_EMAILS"].forEach((k, i) => (had[i] === undefined ? delete process.env[k] : (process.env[k] = had[i])));
});
