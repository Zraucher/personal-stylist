import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { addPiece } from "@/lib/closet/add-piece";
import { scrapeProduct } from "@/lib/retail/scrape";

export const maxDuration = 60;

const Body = z.object({ id: z.uuid(), action: z.enum(["add", "skip"]) });

/** Add a piece found in an order email to the closet, or skip it. */
export async function POST(request: NextRequest) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ detail: "You're signed out. Sign in again to do this." }, { status: 401 });
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ detail: "Couldn't read that. Refresh and try again." }, { status: 400 });
  const { id, action } = parsed.data;

  // Claim the row first, so a double tap can't add the piece twice.
  const { data: f, error } = await supabase
    .from("found_purchases")
    .update({ status: action === "add" ? "added" : "skipped" })
    .eq("id", id)
    .eq("user_id", user.id)
    .eq("status", "pending")
    .select("name, brand, color, size, price, url")
    .maybeSingle();
  if (error) return NextResponse.json({ detail: "Couldn't save that. Try again." }, { status: 500 });
  if (f && action === "add") {
    // The store page is only for the photo and fabric: what was bought comes from the order.
    const page = f.url ? await scrapeProduct(f.url).catch(() => null) : null;
    const added = await addPiece(supabase, user.id, f.url, {
      name: f.name,
      brand: f.brand ?? page?.brand ?? null,
      price: f.price != null ? Number(f.price) : (page?.price ?? null),
      colorway: f.color ?? page?.colorway ?? null,
      material: page?.material ?? null,
      imageUrl: page?.imageUrl ?? null,
      size: f.size,
    }).catch(() => null);
    if (!added) {
      await supabase.from("found_purchases").update({ status: "pending" }).eq("id", id).eq("user_id", user.id);
      return NextResponse.json({ detail: "Couldn't add it to your closet. Try again." }, { status: 500 });
    }
    revalidatePath("/closet/basics");
  }
  revalidatePath("/closet");
  return NextResponse.json({ ok: true });
}
