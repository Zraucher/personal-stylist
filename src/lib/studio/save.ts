import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { CLOSET_BUCKET } from "@/lib/closet/images";
import { ANGLE_SLOTS } from "./angles";
import { discard } from "./photos";
import { settled, spotChanges, type ShotRow } from "./result";

// Puts the chosen pictures on the person's Profile and closes the set.
// `db` is the admin client, as in run.ts: every function takes the signed-in person's id.

type Result = { ok: true } | { ok: false; error: string };
const no = (error: string): Result => ({ ok: false, error });
const TRY_AGAIN = "Something went wrong on our side. Your pictures are still here. Try again.";

/** Which photo is in each Profile spot. People can edit these rows, so a path outside their own folder is never read, signed or deleted. */
export async function profileSpots(db: SupabaseClient, userId: string): Promise<Record<string, string>> {
  const { data, error } = await db.from("profile_photos").select("slot, image_path").eq("user_id", userId);
  if (error) throw new Error(`profile_photos read failed: ${error.message}`);
  const own = (data as Array<{ slot: string; image_path: string }>).filter((p) => p.image_path.startsWith(`${userId}/profile/`) && !p.image_path.includes(".."));
  return Object.fromEntries(own.map((p) => [p.slot, p.image_path]));
}

/**
 * `use`: the chosen pictures. `replaces`: the photos the person agreed to delete; if any other would go, nothing is changed.
 * Safe to run again after stopping partway: a picture always lands in the same file.
 */
export async function saveToProfile(db: SupabaseClient, userId: string, setId: string, use: string[], replaces: string[]): Promise<Result> {
  const [{ data: set }, { data, error }, now] = await Promise.all([
    db.from("photo_sets").select("front_path").eq("id", setId).eq("user_id", userId).eq("status", "review").maybeSingle(),
    db.from("photo_set_shots").select("*").eq("set_id", setId).eq("user_id", userId),
    profileSpots(db, userId),
  ]);
  if (!set || error) return no("Couldn't find that photo set. Refresh and try again.");
  const shots = data as ShotRow[];
  if (!shots.every(settled)) return no("A picture is still being made. Wait for it to finish.");
  const chosen = shots.filter((s) => use.includes(s.id) && s.status === "ready" && (s.angle !== "000" || s.image_path === set.front_path));
  if (!use.length || chosen.length !== use.length || new Set(chosen.map((s) => s.angle)).size !== chosen.length) return no("Something was off with those pictures. Refresh and pick again.");

  const store = db.storage.from(CLOSET_BUCKET);
  const rows = chosen.map((s) => ({ from: s.image_path!, slot: ANGLE_SLOTS[s.angle] as string, angle: s.angle, to: `${userId}/profile/${s.id}.png` }));
  // Already saved by a run that stopped partway: nothing there to replace.
  const others = Object.fromEntries(Object.entries(now).filter(([slot, path]) => !rows.some((r) => r.slot === slot && r.to === path)));
  const { removed, movesFront } = spotChanges(rows.map((r) => r.angle), others);
  const goes = removed.map((slot) => others[slot]);
  if (goes.some((path) => !replaces.includes(path))) return no("Your Profile photos changed since you opened this page. Refresh and check your ticks.");

  const copied = await Promise.all(
    rows.map(async (r) => {
      const { data: file } = await store.download(r.from);
      return !!file && !(await store.upload(r.to, file, { contentType: file.type, upsert: true })).error;
    })
  );
  if (!copied.every(Boolean)) return no(TRY_AGAIN);

  if (movesFront) {
    const { error: moveError } = await db.from("profile_photos").update({ slot: "full_front_2" }).eq("user_id", userId).eq("slot", "full_front").eq("image_path", others.full_front);
    if (moveError) return no(TRY_AGAIN);
  }
  const { error: saveError } = await db
    .from("profile_photos")
    .upsert(rows.map((r) => ({ user_id: userId, slot: r.slot, image_path: r.to, source: "made", updated_at: new Date().toISOString() })), { onConflict: "user_id,slot" });
  if (saveError) return no(TRY_AGAIN);

  // The pictures are safely on the Profile. What's left is tidying up, and the daily job gets to a set that stays open.
  if (goes.length && (await store.remove(goes)).error) console.error("replaced profile photos not deleted", goes.length);
  if (!(await discard(db, userId, setId, "applied"))) console.error("saved photo set not closed", setId);
  return { ok: true };
}
