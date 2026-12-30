import { NextResponse } from "next/server";
import { AiError, aiErrorStatus } from "@/lib/ai/claude";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { checkPhotos, currentSet, studioOpen } from "@/lib/studio/photos";
import { MAX_PHOTOS } from "@/lib/studio/readings";

export const maxDuration = 120;

const fail = (error: string, status: number) => NextResponse.json({ error }, { status });

/** Checks the photos dropped into the person's open set. Only new photos are read, so tapping again costs nothing. */
export async function POST() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return fail("You're signed out. Sign in again to check your photos.", 401);
  if (!studioOpen(user.email)) return fail("This isn't available yet.", 404);

  const db = createAdminClient();
  try {
    const set = await currentSet(db, user.id);
    if (set?.status !== "checking") return fail("Couldn't find those photos. Refresh the page and try again.", 409);
    const result = await checkPhotos(db, user.id, set.id);
    if (result === "ok") return NextResponse.json({ ok: true });
    if (result === "too_many") return fail(`Keep it to ${MAX_PHOTOS} photos. Remove a few, then check again.`, 422);
    if (result === "daily_limit") return fail("That's more photos than we can check for you in one day. They're saved, so try again tomorrow, or remove a few.", 429);
    if (result === "minor") return fail("We can't use these photos. This tool is only for people 18 and older, and someone here looks younger. We've deleted the photos. If that's a mistake, start again with recent photos of you.", 422);
    return fail("We couldn't check every photo. Try again.", 502);
  } catch (err) {
    if (err instanceof AiError) {
      console.error("studio check", err.code, err.message.slice(0, 300));
      return fail(err.code === "limit" ? err.message : "We couldn't check your photos right now. They're saved, so try again in a minute.", aiErrorStatus(err));
    }
    console.error("studio check", err);
    return fail("We couldn't check your photos. Try again.", 500);
  }
}
