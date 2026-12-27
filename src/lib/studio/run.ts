import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { asUser, overDailyLimit, recordSpend } from "@/lib/ai/budget";
import { limitMessage } from "@/lib/ai/cost";
import { CLOSET_BUCKET } from "@/lib/closet/images";
import { signedPhoto } from "@/lib/tryon/load";
import { ANGLE_SLOTS, pickRefs, studioPrompt, TURNED, type Angle, type Reading, type Refs, type Step } from "./angles";
import { look, STEPS, submit } from "./fal-queue";

// Runs a photo set from start to review. `db` is the admin client, because people can't write these tables:
// every entry point takes the signed-in person's id and only touches their own set.

export const SETS_PER_30_DAYS = 2;
export const REDOS_PER_SET = 10;
const FRONTS = [1, 2];
/** Still in a passing state after this long means the server stopped partway. */
const STALE_MS = 2 * 60_000;
const GIVE_UP_MS = 10 * 60_000;

type SetRow = { id: string; user_id: string; status: string; refs: Refs | null; front_path: string | null; since: string };
type Shot = {
  id: string;
  user_id: string;
  angle: Angle;
  attempt: number;
  step: Step;
  status: "sending" | "queued" | "saving" | "ready" | "failed";
  job_url: string | null;
  image_path: string | null;
  usd: number;
  since: string;
};
type Result = { ok: true } | { ok: false; error: string };
const no = (error: string): Result => ({ ok: false, error });
const TRY_AGAIN = "Something went wrong on our side. Try again.";
const NOT_FOUND = "Couldn't find that photo set. Refresh and try again.";

const age = (row: { since: string }) => Date.now() - Date.parse(row.since);
const settled = (s: Shot) => s.status === "ready" || s.status === "failed";

async function mySet(db: SupabaseClient, userId: string, setId: string): Promise<SetRow | null> {
  const { data } = await db.from("photo_sets").select("id, user_id, status, refs, front_path, since").eq("id", setId).eq("user_id", userId).maybeSingle();
  return data as SetRow | null;
}

async function shotsOf(db: SupabaseClient, setId: string): Promise<Shot[]> {
  const { data, error } = await db.from("photo_set_shots").select("*").eq("set_id", setId);
  if (error) throw new Error(`photo_set_shots read failed: ${error.message}`);
  return data as Shot[];
}

/** Changes a row only if nobody else has since we read it, so of two runs exactly one gets it back. */
async function claim<T extends { id: string; status: string; since: string }>(db: SupabaseClient, table: "photo_sets" | "photo_set_shots", row: T, patch: Record<string, unknown>): Promise<T | null> {
  const { data, error } = await db
    .from(table)
    .update({ since: new Date().toISOString(), ...patch })
    .eq("id", row.id)
    .eq("status", row.status)
    .eq("since", row.since)
    .select("*");
  if (error) console.error(`${table} update failed`, error.message);
  return (data?.[0] as T | undefined) ?? null;
}

/** Opens a set for uploads, or returns the one already open. */
export async function openSet(db: SupabaseClient, userId: string, consentVersion: number): Promise<string | null> {
  const { data: made } = await db.from("photo_sets").insert({ user_id: userId, consent_version: consentVersion }).select("id").maybeSingle();
  if (made) return made.id;
  const { data: open } = await db.from("photo_sets").select("id").eq("user_id", userId).in("status", ["checking", "front", "angles", "review"]).maybeSingle();
  return open?.id ?? null;
}

/** Picks the reference photos and orders two fronts to choose from. */
export async function startFronts(db: SupabaseClient, userId: string, setId: string, readings: Reading[]): Promise<Result> {
  if (!process.env.FAL_KEY) return no("Making photos isn't switched on yet.");
  const set = await mySet(db, userId, setId);
  if (set?.status !== "checking") return no(NOT_FOUND);
  if (readings.some((r) => !r.path.startsWith(`${userId}/studio/${setId}/`) || r.path.includes(".."))) return no("Those photos aren't from this set. Upload them again.");
  const refs = pickRefs(readings);
  if (!refs) return no("Add at least one clear head-to-feet photo facing the camera and one clear photo of your face.");

  // A set that failed on our side doesn't count.
  const monthAgo = new Date(Date.now() - 30 * 86_400_000).toISOString();
  const { count, error } = await db.from("photo_sets").select("id", { count: "exact", head: true }).eq("user_id", userId).neq("status", "failed").gte("started_at", monthAgo);
  if (error) return no(TRY_AGAIN);
  if ((count ?? 0) >= SETS_PER_30_DAYS) return no(`You can make ${SETS_PER_30_DAYS} photo sets every 30 days. Try again later.`);
  if (await asUser(userId, overDailyLimit)) return no(limitMessage());

  const mine = await claim(db, "photo_sets", set, { status: "front", refs, started_at: new Date().toISOString() });
  if (!mine) return no(NOT_FOUND);
  return send(db, mine, FRONTS.map((attempt) => ({ angle: "000", attempt, step: "body" })));
}

/** The person picked a front: order the other 7 from it. */
export async function pickFront(db: SupabaseClient, userId: string, setId: string, shotId: string): Promise<Result> {
  const set = await mySet(db, userId, setId);
  if (set?.status !== "front") return no(NOT_FOUND);
  const shot = (await shotsOf(db, setId)).find((s) => s.id === shotId && s.status === "ready");
  if (!shot) return no(NOT_FOUND);
  if (await asUser(userId, overDailyLimit)) return no(limitMessage());
  const mine = await claim(db, "photo_sets", set, { status: "angles", front_path: shot.image_path });
  if (!mine) return no(NOT_FOUND);
  return send(db, mine, TURNED.map((angle) => ({ angle, attempt: 1, step: "angle" })));
}

/** Makes one picture again. `faceOnly` keeps the latest finished one and corrects just its head. */
export async function redo(db: SupabaseClient, userId: string, setId: string, angle: Angle, faceOnly = false): Promise<Result> {
  const set = await mySet(db, userId, setId);
  if (!set || !Object.hasOwn(ANGLE_SLOTS, angle) || set.status !== (angle === "000" ? "front" : "review")) return no(NOT_FOUND);
  const shots = await shotsOf(db, setId);
  const mine = shots.filter((s) => s.angle === angle).sort((a, b) => b.attempt - a.attempt);
  if (!mine.every(settled)) return no("That picture is still being made.");
  // Pictures that failed don't use up a redo.
  const redos = shots.filter((s) => s.status !== "failed").length - FRONTS.length - (set.status === "review" ? TURNED.length : 0);
  if (redos >= REDOS_PER_SET) return no(`That's all ${REDOS_PER_SET} redos for this set.`);
  const base = faceOnly ? mine.find((s) => s.status === "ready")?.image_path : null;
  if (faceOnly && !base) return no("There's no finished picture to fix yet.");
  if (await asUser(userId, overDailyLimit)) return no(limitMessage());
  return send(db, set, [{ angle, attempt: (mine[0]?.attempt ?? 0) + 1, step: base ? "face" : angle === "000" ? "body" : "angle", image_path: base ?? null }]);
}

type NewShot = Pick<Shot, "angle" | "attempt" | "step"> & { image_path?: string | null };
/** Saves the rows before ordering: a double tap hits the unique key and never reaches the paid call. */
async function send(db: SupabaseClient, set: SetRow, rows: NewShot[]): Promise<Result> {
  const { data, error } = await db.from("photo_set_shots").insert(rows.map((r) => ({ ...r, set_id: set.id, user_id: set.user_id }))).select("*");
  if (error) {
    console.error("photo_set_shots insert failed", error.message);
    return no(TRY_AGAIN);
  }
  await Promise.all((data as Shot[]).map((s) => order(db, set, s)));
  return { ok: true };
}

/** Orders the picture for a row in "sending". */
async function order(db: SupabaseClient, set: SetRow, shot: Shot): Promise<void> {
  const { photos, faces } = set.refs!;
  const paths =
    shot.step === "body" ? photos : shot.step === "angle" ? [set.front_path!, ...photos.slice(0, 4)] : [shot.image_path!, ...(shot.angle === "000" ? [] : [set.front_path!]), ...faces];
  const urls = (await Promise.all(paths.map((p) => signedPhoto(db, p)))).filter((u) => u !== null);
  const job = urls.length === paths.length ? await submit(process.env.FAL_KEY!, shot.step, studioPrompt(shot.step, shot.angle), urls) : null;
  await claim(db, "photo_set_shots", shot, job ? { status: "queued", job_url: job } : { status: "failed" });
}

/** Fetches what's finished, saves it, and moves the set on. Safe to run many times at once. */
export async function collect(db: SupabaseClient, userId: string, setId: string): Promise<{ status: string; working: boolean } | null> {
  const set = await mySet(db, userId, setId);
  if (!set) return null;
  await Promise.all((await shotsOf(db, setId)).map((s) => collectShot(db, set, s)));

  const shots = await shotsOf(db, setId);
  const working = !shots.every(settled);
  // The rows are added just after the status changes; if they never came, don't wait for them forever.
  const all = age(set) > STALE_MS || (set.status === "front" ? shots.length > 0 : TURNED.every((a) => shots.some((s) => s.angle === a)));
  if (all && !working) {
    if (set.status === "front" && shots.every((s) => s.status === "failed")) await claim(db, "photo_sets", set, { status: "failed" });
    if (set.status === "angles") await claim(db, "photo_sets", set, { status: "review" });
  }
  return { status: (await mySet(db, userId, setId))?.status ?? set.status, working };
}

async function collectShot(db: SupabaseClient, set: SetRow, shot: Shot): Promise<void> {
  const stale = age(shot) > STALE_MS;
  // We never heard back about the order. It may have been charged, so count it and don't order again by ourselves.
  if (shot.status === "sending" && stale) return void (await finish(db, shot, { status: "failed" }, true));
  if (shot.status !== "queued" && !(shot.status === "saving" && stale)) return;

  const got = await look(process.env.FAL_KEY!, shot.job_url!);
  if (got.state === "waiting" && age(shot) < GIVE_UP_MS) return;
  if (got.state !== "done") return void (await finish(db, shot, { status: "failed" }, got.state === "waiting" || got.charged));

  const mine = await claim(db, "photo_set_shots", shot, { status: "saving" });
  if (!mine) return;
  const path = `${set.user_id}/studio/${set.id}/${shot.angle}-${shot.attempt}-${shot.step}.png`;
  const { error } = await db.storage.from(CLOSET_BUCKET).upload(path, got.image, { contentType: got.image.type, upsert: true });
  // Left in "saving": once that is stale the next run tries again, while fal still has the picture.
  if (error) return console.error("studio picture save failed", error.message);
  // A new front goes on to have its face corrected; everything else is finished.
  const next = await finish(db, mine, shot.step === "body" ? { status: "sending", step: "face", image_path: path, job_url: null } : { status: "ready", image_path: path }, true);
  if (next?.status === "sending") await order(db, set, next);
}

/** Closes a paid step. Only the run that still holds the row counts the money. */
async function finish(db: SupabaseClient, shot: Shot, patch: Partial<Shot>, charged: boolean): Promise<Shot | null> {
  const usd = charged ? STEPS[shot.step].usd : 0;
  const done = await claim(db, "photo_set_shots", shot, { ...patch, usd: Number(shot.usd) + usd });
  if (done) await asUser(shot.user_id, () => recordSpend(usd));
  return done;
}

/** Keeps collecting until nothing is being made or time runs out. */
export async function collectFor(db: SupabaseClient, userId: string, setId: string, ms: number, everyMs = 3000) {
  const end = Date.now() + ms;
  for (;;) {
    const now = await collect(db, userId, setId);
    if (!now?.working || Date.now() + everyMs > end) return now;
    await new Promise((r) => setTimeout(r, everyMs));
  }
}
