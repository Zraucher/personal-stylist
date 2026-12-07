import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { fetchImage } from "@/lib/retail/scrape";

export const maxDuration = 30;

/**
 * A closet piece's store photo, fetched by our server, so the outfit picture can draw it even when
 * the store blocks other sites from reading its images. Only the owner's own pieces, and only the URL
 * already saved on the piece (fetchImage refuses private addresses and caps the size), so this is not
 * an open proxy.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new NextResponse(null, { status: 404 });
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return new NextResponse(null, { status: 401 });
  const { data: item } = await supabase.from("closet_items").select("source_image_url").eq("id", id).eq("user_id", user.id).maybeSingle();
  const src = item?.source_image_url as string | null | undefined;
  if (!src) return new NextResponse(null, { status: 404 });
  const img = await fetchImage(src);
  if (!img) return new NextResponse(null, { status: 502 });
  return new NextResponse(img.bytes, { headers: { "Content-Type": img.type, "Cache-Control": "private, max-age=86400", "X-Content-Type-Options": "nosniff" } });
}
