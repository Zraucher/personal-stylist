import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { CLOSET_BUCKET } from "@/lib/closet/images";
import { tryOnPath, tryOnSteps, type TryOnPiece } from "./steps";

const BODY_SLOTS = ["full_front", "full_three_quarter"];

export const tryOnOn = () => !!(process.env.HF_CREDENTIALS || process.env.FAL_KEY);

export async function signedPhoto(supabase: SupabaseClient, path: string): Promise<string | null> {
  const { data } = await supabase.storage.from(CLOSET_BUCKET).createSignedUrl(path, 3600);
  return data?.signedUrl ?? null;
}

/** The person's full-body photo, the outfit's pieces, and where the finished picture is kept. */
export async function loadTryOn(supabase: SupabaseClient, userId: string, itemIds: string[]) {
  const [{ data: photos }, { data: pieces }] = await Promise.all([
    supabase.from("profile_photos").select("slot, image_path").eq("user_id", userId).in("slot", BODY_SLOTS),
    // In a fixed order: the saved picture is found by the pieces in the order they come back.
    supabase.from("closet_items").select("id, name, colors, image_path, category, subcategory").eq("user_id", userId).in("id", itemIds).order("id"),
  ]);
  const body = BODY_SLOTS.map((s) => photos?.find((p) => p.slot === s)?.image_path as string | undefined).find(Boolean) ?? null;
  const steps = tryOnSteps((pieces ?? []) as TryOnPiece[]);
  return { body, steps, out: body && steps.length ? tryOnPath(userId, body, steps) : null };
}

/** For the Today page: null when try-on can't be used for this outfit, `url` null when the picture isn't made yet. */
export async function tryOnState(supabase: SupabaseClient, userId: string, itemIds: string[]): Promise<{ url: string | null; needsPhoto: boolean } | null> {
  if (!tryOnOn()) return null;
  const { body, steps, out } = await loadTryOn(supabase, userId, itemIds);
  if (!steps.length) return null;
  return { url: out && (await signedPhoto(supabase, out)), needsPhoto: !body };
}
