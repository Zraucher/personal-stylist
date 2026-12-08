import type { SupabaseClient } from "@supabase/supabase-js";
import { matchBasic } from "./basics";

type NewPiece = { category: string | null; subcategory: string | null; colors: Array<{ name: string }> | null };

/**
 * Tick the basic a newly added piece fills, so My Basics stays current without a second step.
 * A ticked basic that is only a placeholder (no photo) hands its place to the real piece and is put away, not deleted.
 * Best effort: a failure here never stops the piece being saved.
 */
export async function linkBasic(supabase: SupabaseClient, userId: string, itemId: string, piece: NewPiece): Promise<void> {
  const [{ data: profile }, { data: ticked }] = await Promise.all([
    supabase.from("profiles").select("presentation").eq("id", userId).maybeSingle(),
    supabase.from("closet_items").select("id, generic_id, image_path").eq("user_id", userId).neq("status", "gone").not("generic_id", "is", null),
  ]);
  const rows = ticked ?? [];
  const taken = new Set(rows.filter((r) => r.image_path).map((r) => r.generic_id as string));
  const basic = matchBasic(piece, (profile?.presentation as string | null) ?? null, taken);
  if (!basic) return;
  const placeholders = rows.filter((r) => r.generic_id === basic.id && !r.image_path).map((r) => r.id as string);
  if (placeholders.length) await supabase.from("closet_items").update({ status: "gone", generic_id: null }).in("id", placeholders).eq("user_id", userId);
  await supabase.from("closet_items").update({ generic_id: basic.id }).eq("id", itemId).eq("user_id", userId);
}
