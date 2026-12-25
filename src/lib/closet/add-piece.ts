import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { aiAvailable, MODELS } from "@/lib/ai/claude";
import { tagImage, type GarmentTags } from "@/lib/ai/tag";
import type { ScrapedProduct } from "@/lib/retail/scrape";
import { guessCategory } from "./guess";
import { linkBasic } from "./link-basic";
import { storeRemotePhoto } from "./photo";

export const ITEM = "id, name, brand, price, category, subcategory, colors, image_path, source_image_url";

type Product = Pick<ScrapedProduct, "name" | "brand" | "price" | "colorway" | "material" | "imageUrl"> & { size?: string | null };

/** Add a bought product to the closet with the store's photo and our tags. Null when it couldn't be saved. */
export async function addPiece(supabase: SupabaseClient, userId: string, url: string | null, product: Product) {
  const photo = product.imageUrl ? await storeRemotePhoto(supabase, userId, product.imageUrl) : null;
  const stored = photo && "path" in photo ? photo : null;
  let tags: GarmentTags | null = null;
  if (stored && aiAvailable()) {
    const hint = [product.brand, product.name, product.colorway && `color: ${product.colorway}`, product.material].filter(Boolean).join(" · ");
    tags = await tagImage({ data: Buffer.from(stored.bytes).toString("base64"), mediaType: stored.type }, { hint, model: MODELS.fast }).catch(() => null);
  }
  const guess = guessCategory(product.name);

  const { data: item, error } = await supabase
    .from("closet_items")
    .insert({
      user_id: userId,
      name: (product.name ?? tags?.name ?? "New piece").slice(0, 120),
      category: tags?.category ?? guess?.category ?? null,
      subcategory: tags?.subcategory ?? guess?.subcategory ?? null,
      colors: tags?.colors ?? (product.colorway ? [{ name: product.colorway.slice(0, 40).toLowerCase() }] : []),
      pattern: tags?.pattern ?? null,
      material: tags?.material ?? product.material ?? null,
      construction: tags?.construction ?? [],
      formality: tags?.formality ?? null,
      warmth: tags?.warmth ?? null,
      seasons: tags?.seasons ?? [],
      brand: product.brand ?? null,
      price: product.price ?? null,
      size: product.size ?? null,
      image_path: stored?.path ?? null,
      source_page_url: url,
      // The photo didn't copy: offer it on the "photos we found" page instead of losing it.
      source_image_url: stored ? null : product.imageUrl,
      status: "available",
    })
    .select(ITEM)
    .single();
  if (error || !item) return null;
  await linkBasic(supabase, userId, item.id as string, item).catch(() => {});
  return { item, tagged: !!tags };
}
