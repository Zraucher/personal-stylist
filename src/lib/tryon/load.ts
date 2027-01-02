import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { CLOSET_BUCKET } from "@/lib/closet/images";
import { tryOnPath, tryOnSteps, VIEWS, type TryOnPiece, type View, type Views } from "./steps";

const BODY_SLOTS = ["full_front", "full_three_quarter"];
const VIEW_SLOTS: Record<View, string[]> = { side: ["full_side", "full_side_2"], back: ["full_back"] };

export const tryOnOn = () => !!(process.env.HF_CREDENTIALS || process.env.FAL_KEY);

export async function signedPhoto(supabase: SupabaseClient, path: string): Promise<string | null> {
  const { data } = await supabase.storage.from(CLOSET_BUCKET).createSignedUrl(path, 3600);
  return data?.signedUrl ?? null;
}

/** The person's full-body photo, the outfit's pieces, and where the finished picture is kept; the same for each view they have a photo for. */
export async function loadTryOn(supabase: SupabaseClient, userId: string, itemIds: string[]) {
  const [{ data: photos }, { data: pieces }] = await Promise.all([
    supabase.from("profile_photos").select("slot, image_path").eq("user_id", userId).in("slot", [...BODY_SLOTS, ...Object.values(VIEW_SLOTS).flat()]),
    // In a fixed order: the saved picture is found by the pieces in the order they come back.
    supabase.from("closet_items").select("id, name, colors, image_path, category, subcategory").eq("user_id", userId).in("id", itemIds).order("id"),
  ]);
  const first = (slots: string[]) => slots.map((s) => photos?.find((p) => p.slot === s)?.image_path as string | undefined).find(Boolean) ?? null;
  const body = first(BODY_SLOTS);
  const steps = tryOnSteps((pieces ?? []) as TryOnPiece[]);
  const out = body && steps.length ? tryOnPath(userId, body, steps) : null;
  const views: Partial<Record<View, { body: string; out: string }>> = {};
  for (const v of VIEWS) {
    const from = first(VIEW_SLOTS[v]);
    // Made from the front picture too, so a new front means new views.
    if (from && out) views[v] = { body: from, out: tryOnPath(userId, `${from}|${out}`, steps) };
  }
  return { body, steps, out, views };
}

export async function signedViews(supabase: SupabaseClient, views: Awaited<ReturnType<typeof loadTryOn>>["views"]): Promise<Views> {
  return Object.fromEntries(await Promise.all(Object.entries(views).map(async ([v, { out }]) => [v, await signedPhoto(supabase, out)])));
}

/** For the Today page: null when try-on can't be used for this outfit, `url` null when the picture isn't made yet. */
export async function tryOnState(supabase: SupabaseClient, userId: string, itemIds: string[]): Promise<{ url: string | null; views: Views; needsPhoto: boolean } | null> {
  if (!tryOnOn()) return null;
  const { body, steps, out, views } = await loadTryOn(supabase, userId, itemIds);
  if (!steps.length) return null;
  const url = out && (await signedPhoto(supabase, out));
  return { url, views: url ? await signedViews(supabase, views) : {}, needsPhoto: !body };
}
