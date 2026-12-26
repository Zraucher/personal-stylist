import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { ClosetPiece } from "@/lib/today/candidates";
import { signedImageUrls } from "@/lib/closet/images";
import type { LabPiece } from "./piece";

/** The closet as the piece editor shows it, with photo links. */
export async function editorPieces(supabase: SupabaseClient, closet: ClosetPiece[]): Promise<LabPiece[]> {
  const path = (p: ClosetPiece) => (p as ClosetPiece & { imagePath?: string | null }).imagePath ?? null;
  const urls = await signedImageUrls(supabase, closet.map(path));
  return closet.map((p) => ({ id: p.id, name: p.name, category: p.category, subcategory: p.subcategory, colors: p.colors, url: urls[path(p) ?? ""] ?? null }));
}
