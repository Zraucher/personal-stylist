import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { CLOSET_BUCKET } from "@/lib/closet/images";
import { CUTOUT } from "@/lib/closet/cutout";
import { overDailyLimit, recordSpend } from "@/lib/ai/budget";
import { CUTOUT_USD, limitMessage } from "@/lib/ai/cost";
import { fetchImage } from "@/lib/retail/scrape";

export const maxDuration = 60;

const FAL = "https://fal.run/fal-ai/birefnet/v2";
const Body = z.object({ path: z.string().min(1).max(300) });
const fail = (error: string, status: number) => NextResponse.json({ error }, { status });

/**
 * Background removal with a segmentation model, for photos the free in-browser cut-out can't do
 * (busy or patterned backgrounds). Returns the PNG with transparency; the browser crops and saves it
 * the same way as the free one.
 */
export async function POST(request: NextRequest) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return fail("You're signed out. Sign in again.", 401);
  const parsed = Body.safeParse(await request.json().catch(() => null));
  const path = parsed.success ? parsed.data.path : "";
  // Only the person's own photo as taken: not someone else's folder, not a cut-out of a cut-out.
  if (!path.startsWith(`${user.id}/`) || path.includes("..") || CUTOUT.test(path)) return fail("That photo isn't from your closet.", 403);
  const key = process.env.FAL_KEY;
  if (!key) return fail("Background removal is off right now. Try again later.", 503);
  if (await overDailyLimit()) return fail(limitMessage(), 429);

  const { data: signed } = await supabase.storage.from(CLOSET_BUCKET).createSignedUrl(path, 300);
  if (!signed?.signedUrl) return fail("That photo is missing. Upload it again.", 404);
  try {
    const res = await fetch(FAL, {
      method: "POST",
      headers: { Authorization: `Key ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ image_url: signed.signedUrl, model: "General Use (Light)", operating_resolution: "1024x1024", output_format: "png", refine_foreground: true }),
      signal: AbortSignal.timeout(50_000),
    });
    if (!res.ok) throw new Error(`fal ${res.status}`);
    const out = (await res.json()) as { image?: { url?: string } };
    const img = out.image?.url ? await fetchImage(out.image.url) : null;
    if (!img) throw new Error("no image");
    await recordSpend(CUTOUT_USD);
    return new NextResponse(img.bytes, { headers: { "Content-Type": img.type, "Cache-Control": "no-store" } });
  } catch (e) {
    console.error("cutout failed", e);
    return fail("Couldn't take out the background. Try again.", 502);
  }
}
