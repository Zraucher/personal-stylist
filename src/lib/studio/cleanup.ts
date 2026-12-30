import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { discard, KEEP_DAYS, OPEN } from "./photos";
import { collect } from "./run";

/** Deletes sets nobody has touched for a week, with their photos. Run by the daily job for everyone. */
export async function deleteOldSets(db: SupabaseClient): Promise<number> {
  const cutoff = new Date(Date.now() - KEEP_DAYS * 86_400_000).toISOString();
  const { data, error } = await db.from("photo_sets").select("id, user_id").in("status", OPEN).lt("since", cutoff).limit(50);
  if (error) throw new Error(`old photo sets read failed: ${error.message}`);
  let gone = 0;
  for (const set of data as Array<{ id: string; user_id: string }>) {
    // A redo changes the picture's row, not the set's.
    const { data: recent, error: readError } = await db.from("photo_set_shots").select("id").eq("set_id", set.id).gte("since", cutoff).limit(1);
    if (readError || recent.length) continue;
    try {
      // Closes off anything that was still being made when the person left.
      await collect(db, set.user_id, set.id);
      if (await discard(db, set.user_id, set.id)) gone++;
      else console.error("old photo set not deleted", set.id);
    } catch (e) {
      console.error("old photo set not deleted", set.id, e);
    }
  }
  return gone;
}
