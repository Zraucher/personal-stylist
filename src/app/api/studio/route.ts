import { after, NextResponse } from "next/server";
import { z } from "zod";
import { pushToUser } from "@/lib/push/send";
import { ANGLE_SLOTS, HEARING, WRONGS, type Angle } from "@/lib/studio/angles";
import { signedImageUrls } from "@/lib/closet/images";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { currentSet, dropped, studioOpen } from "@/lib/studio/photos";
import { needs } from "@/lib/studio/readings";
import { pathsOf } from "@/lib/studio/result";
import { collect, collectFor, pickFront, redo, startFronts, viewSet } from "@/lib/studio/run";

// Starts pictures and reports progress. The work goes on after the reply, so closing the app doesn't stop it.
export const maxDuration = 300;
const KEEP_GOING_MS = 240_000;

const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("start"), hearing: z.enum(HEARING) }),
  z.object({ action: z.literal("pick"), shot: z.uuid() }),
  z.object({ action: z.literal("redo"), angle: z.enum(Object.keys(ANGLE_SLOTS) as [Angle, ...Angle[]]), wrong: z.enum(WRONGS).nullable(), from: z.uuid().nullish() }),
]);

const fail = (error: string, status: number) => NextResponse.json({ error }, { status });

async function mine() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: fail("You're signed out. Sign in again to see your pictures.", 401) };
  if (!studioOpen(user.email)) return { error: fail("This isn't available yet.", 404) };
  const db = createAdminClient();
  const set = await currentSet(db, user.id);
  return set ? { db, userId: user.id, set } : { error: fail("Couldn't find that photo set. Refresh and try again.", 409) };
}

async function show(db: ReturnType<typeof createAdminClient>, userId: string, setId: string) {
  const view = await viewSet(db, userId, setId);
  if (!view) return fail("Couldn't find that photo set. Refresh and try again.", 409);
  return NextResponse.json({ view, urls: await signedImageUrls(db, pathsOf(view)) });
}

/** Progress. Each look also moves the work along, in case the run that started it was cut off. */
export async function GET() {
  try {
    const me = await mine();
    if (me.error) return me.error;
    const { db, userId, set } = me;
    if (set.status !== "checking") after(() => collect(db, userId, set.id).catch((e) => console.error("studio collect failed", e)));
    return await show(db, userId, set.id);
  } catch (e) {
    console.error("studio progress failed", e);
    return fail("Couldn't check on your pictures.", 500);
  }
}

const NEWS: Record<string, { title: string; body: string } | undefined> = {
  front: { title: "Your front pictures are ready", body: "Pick the one that looks most like you." },
  review: { title: "Your 8 pictures are ready", body: "Have a look at how they turned out." },
  checking: { title: "Your pictures didn't work", body: "It didn't count as one of your sets. Try again." },
};

export async function POST(req: Request) {
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return fail("Something was off with that request. Refresh and try again.", 400);
  const body = parsed.data;
  try {
    const me = await mine();
    if (me.error) return me.error;
    const { db, userId, set } = me;

    let result: { ok: true } | { ok: false; error: string };
    if (body.action === "start") {
      const readings = (await dropped(db, userId, set.id)).flatMap((p) => p.reading ?? []);
      if (needs(readings).length) return fail("Your photos aren't ready yet. Refresh to see what's still needed.", 409);
      result = await startFronts(db, userId, set.id, readings, body.hearing);
    } else if (body.action === "pick") result = await pickFront(db, userId, set.id, body.shot);
    else result = await redo(db, userId, set.id, body.angle, body.wrong, body.from);
    if (!result.ok) return fail(result.error, 409);

    after(async () => {
      try {
        const now = await collectFor(db, userId, set.id, KEEP_GOING_MS);
        const news = now && !now.working && body.action !== "redo" ? NEWS[now.status] : undefined;
        if (news) await pushToUser(userId, "photos", { ...news, url: "/profile/studio" });
      } catch (e) {
        console.error("studio run failed", e);
      }
    });
    return await show(db, userId, set.id);
  } catch (e) {
    console.error("studio start failed", e);
    return fail("Something went wrong on our side. Refresh and try again.", 500);
  }
}
