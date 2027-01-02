import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { overDailyLimit, recordSpend } from "@/lib/ai/budget";
import { limitMessage, TRYON_USD } from "@/lib/ai/cost";
import { CLOSET_BUCKET } from "@/lib/closet/images";
import { higgsfieldEdit, type Made } from "@/lib/tryon/higgsfield";
import { loadTryOn, signedPhoto, signedViews, tryOnOn } from "@/lib/tryon/load";
import { DAILY_TRYONS, MAX_VIEW_PIECES, tryOnPrompt, VIEWS } from "@/lib/tryon/steps";

// "See it on me": dresses the person's full-body Profile photo in the whole outfit (shoes, bag and accessories too)
// in one call, or their side or back photo once the front picture is made: on Higgsfield when its key is set, else Nano Banana 2 edit on fal.
export const maxDuration = 120;

const FAL = "https://fal.run/fal-ai/nano-banana-2/edit";
const Body = z.object({ itemIds: z.array(z.string().uuid()).min(1).max(12), view: z.enum(VIEWS).optional() });
const fail = (error: string, status: number) => NextResponse.json({ error }, { status });

async function falEdit(key: string, prompt: string, image_urls: string[]): Promise<Made> {
  const res = await fetch(FAL, {
    method: "POST",
    headers: { Authorization: `Key ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ prompt, image_urls, num_images: 1, aspect_ratio: "auto", resolution: "1K", output_format: "png" }),
  }).catch(() => null);
  const json = (await res?.json().catch(() => null)) as { images?: Array<{ url?: string }> } | null;
  return { url: (res?.ok && json?.images?.[0]?.url) || null, charged: !!res?.ok, detail: `${res?.status} ${JSON.stringify(json).slice(0, 300)}` };
}

export async function POST(req: NextRequest) {
  const { HF_CREDENTIALS: hf, FAL_KEY: fal } = process.env;
  if (!tryOnOn()) return fail("Try-on isn't switched on yet.", 503);
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return fail("Couldn't read that outfit. Refresh and try again.", 400);

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return fail("You're signed out. Sign in again to try this on.", 401);

  const { body: front, steps: all, out: frontOut, views } = await loadTryOn(supabase, user.id, parsed.data.itemIds);
  if (!front) return fail("Add a full-body photo (Front) in Profile first, then try again.", 409);
  if (!frontOut) return fail("We need a photo of at least one piece in this outfit to try it on.", 422);

  const { view } = parsed.data;
  const target = view ? views[view] : { body: front, out: frontOut };
  if (!target) return fail(`Add a full-body ${view} photo in Profile first, then try again.`, 409);
  const { body, out } = target;
  const steps = view ? all.slice(0, MAX_VIEW_PIECES) : all;
  const answer = async (url: string | null) => NextResponse.json(view ? { url } : { url, views: await signedViews(supabase, views) });

  // Cached: the same photo and pieces were tried before.
  const cached = await signedPhoto(supabase, out);
  if (cached) return answer(cached);
  // The side and back are matched to the front picture, so it comes first.
  if (view && !(await signedPhoto(supabase, frontOut))) return fail("Make the front picture first, then try this view.", 422);

  // shortcut: counts today's pictures in storage (UTC day), no table; a usage table is the upgrade once it's paid.
  const { data: done } = await supabase.storage.from(CLOSET_BUCKET).list(`${user.id}/tryon`, { limit: 100, sortBy: { column: "created_at", order: "desc" } });
  const today = new Date().toISOString().slice(0, 10);
  if ((done ?? []).filter((f) => (f.created_at ?? "").startsWith(today)).length >= DAILY_TRYONS)
    return fail(`That's ${DAILY_TRYONS} try-ons today. More tomorrow.`, 429);
  if (await overDailyLimit()) return fail(limitMessage(), 429);

  const urls = await Promise.all([body, ...steps.flatMap((s) => s.path ?? []), ...(view ? [frontOut] : [])].map((p) => signedPhoto(supabase, p)));
  if (urls.some((u) => !u)) return fail("Couldn't open one of the photos. Try again.", 500);
  const prompt = tryOnPrompt(steps, view);
  const { url: made, charged, detail } = hf ? await higgsfieldEdit(hf, prompt, urls as string[]) : await falEdit(fal!, prompt, urls as string[]);
  if (charged) await recordSpend(TRYON_USD);
  if (!made) {
    console.error("tryon failed", hf ? "higgsfield" : "fal", detail);
    return fail("We couldn't make the picture this time. Try again, or try a clearer full-body photo.", 502);
  }

  const img = await fetch(made).then((r) => (r.ok ? r.blob() : null)).catch(() => null);
  if (!img) return fail("We couldn't make the picture this time. Try again.", 502);
  const { error } = await supabase.storage.from(CLOSET_BUCKET).upload(out, img, { contentType: img.type || "image/png", upsert: true });
  if (error) return fail("Couldn't save the picture. Try again.", 500);
  return answer(await signedPhoto(supabase, out));
}
