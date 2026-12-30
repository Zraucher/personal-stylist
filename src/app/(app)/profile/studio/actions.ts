"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { CONSENT_VERSION, currentSet, discard, markNewest, markReal, removePhoto, studioOpen } from "@/lib/studio/photos";
import { openSet } from "@/lib/studio/run";
import { saveToProfile } from "@/lib/studio/save";

type Result = { ok: true } | { ok: false; error: string };

/** Runs one change on the signed-in person's own open set. The browser never names a set, so it can't name someone else's. */
async function onMySet(change: (db: ReturnType<typeof createAdminClient>, userId: string, setId: string) => Promise<boolean | Result>, failed: string): Promise<Result> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "You're signed out. Sign in again to do this." };
  if (!studioOpen(user.email)) return { ok: false, error: "This isn't available yet." };
  const db = createAdminClient();
  try {
    const set = await currentSet(db, user.id);
    const done = set && (await change(db, user.id, set.id));
    if (!done) return { ok: false, error: failed };
    if (done !== true && !done.ok) return done;
  } catch (e) {
    console.error("studio action failed", e);
    return { ok: false, error: failed };
  }
  revalidatePath("/profile/studio");
  return { ok: true };
}

/** The person ticked the agreement: open a set they can upload into. */
export async function agreeAndStart(agreed: boolean): Promise<Result> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "You're signed out. Sign in again to do this." };
  if (!studioOpen(user.email)) return { ok: false, error: "This isn't available yet." };
  if (agreed !== true) return { ok: false, error: "Tick the box first." };
  if (!(await openSet(createAdminClient(), user.id, CONSENT_VERSION))) return { ok: false, error: "Couldn't start. Try again." };
  revalidatePath("/profile/studio");
  return { ok: true };
}

export async function removeStudioPhoto(path: string): Promise<Result> {
  return onMySet((db, uid, set) => removePhoto(db, uid, set, String(path)), "Couldn't remove that photo. Try again.");
}

export async function looksLikeMeNow(path: string): Promise<Result> {
  return onMySet((db, uid, set) => markNewest(db, uid, set, String(path)), "Couldn't save that. Try again.");
}

export async function itsARealPhoto(path: string): Promise<Result> {
  return onMySet((db, uid, set) => markReal(db, uid, set, String(path)), "Couldn't save that. Try again.");
}

export async function deleteStudioSet(): Promise<Result> {
  return onMySet(discard, "Couldn't delete everything. Try again.");
}

const Save = z.object({ use: z.array(z.uuid()).min(1).max(8), replaces: z.array(z.string()).max(9) });
/** `replaces`: the Profile photos the person was told would be deleted. */
export async function saveStudioSet(use: string[], replaces: string[]): Promise<Result> {
  const asked = Save.safeParse({ use, replaces });
  if (!asked.success) return { ok: false, error: "Something was off with those pictures. Refresh and pick again." };
  const r = await onMySet((db, uid, set) => saveToProfile(db, uid, set, asked.data.use, asked.data.replaces), "Couldn't save those pictures. Refresh and try again.");
  if (r.ok) revalidatePath("/profile");
  return r;
}
