import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { addPiece, ITEM } from "@/lib/closet/add-piece";
import { cleanLink } from "@/lib/retail/link";
import { PageSeen, withPage } from "@/lib/retail/page";
import { safeUrl, scrapeProduct } from "@/lib/retail/scrape";

export const maxDuration = 60;

const Body = z.object({ link: z.string().max(4000), page: PageSeen.optional() });

/** "I bought this": add a piece to the closet from its store link, with the store's photo and our tags. */
export async function POST(request: NextRequest) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "unauthorized", detail: "You're signed out. Sign in again to add this." }, { status: 401 });
  const parsed = Body.safeParse(await request.json().catch(() => null));
  const url = parsed.success ? cleanLink(parsed.data.link) : null;
  if (!url || !safeUrl(url)) return NextResponse.json({ error: "bad_request", detail: "That doesn't look like a store link. Paste the product page's address." }, { status: 400 });

  const { data: existing } = await supabase.from("closet_items").select(ITEM).eq("user_id", user.id).eq("source_page_url", url).neq("status", "gone").limit(1).maybeSingle();
  if (existing) return NextResponse.json({ item: existing, already: true });

  const product = withPage(url, await scrapeProduct(url).catch(() => null), parsed.success ? parsed.data.page : undefined);
  if (!product) return NextResponse.json({ error: "unreadable", detail: "We couldn't read that store's page. Add the piece with a photo instead." }, { status: 422 });
  // A dead product link often lands on a category page, which has a title but no price. Don't add that as a piece.
  if (product.price == null) return NextResponse.json({ error: "not_product", detail: "That page doesn't look like one product. Open the product itself and copy its link, or add the piece with a photo." }, { status: 422 });

  const added = await addPiece(supabase, user.id, url, product);
  if (!added) return NextResponse.json({ error: "save_failed", detail: "Couldn't add it to your closet. Try again." }, { status: 500 });
  const { item, tagged } = added;

  revalidatePath("/closet/basics");
  // Bought it: stop watching its price on the shopping list.
  await supabase.from("wishlist_candidates").update({ watch: false }).eq("user_id", user.id).eq("url", url);
  revalidatePath("/closet");
  return NextResponse.json({ item, already: false, tagged });
}
