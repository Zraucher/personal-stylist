import { notFound } from "next/navigation";
import { PageHeader } from "@/components/ui";
import { signedImageUrls } from "@/lib/closet/images";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { currentSet, dropFolder, dropped, studioOpen } from "@/lib/studio/photos";
import StudioPhotos from "./StudioPhotos";

export const metadata = { title: "Make my photos · valette" };

export default async function StudioPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user || !studioOpen(user.email)) notFound();

  const db = createAdminClient();
  const set = await currentSet(db, user.id);
  const photos = set?.status === "checking" ? await dropped(db, user.id, set.id) : [];
  const urls = await signedImageUrls(supabase, photos.map((p) => p.path));

  return (
    <div className="space-y-6">
      <PageHeader
        back={{ href: "/profile#photos", label: "Profile" }}
        title="Make my photos"
        subtitle="Add a few everyday photos of you. We'll turn them into 8 clean full-body pictures, one from every side, for trying on outfits."
      />
      <StudioPhotos
        status={set?.status ?? null}
        folder={set ? dropFolder(user.id, set.id) : null}
        photos={photos.map((p) => ({ path: p.path, url: urls[p.path] ?? null, reading: p.reading }))}
      />
    </div>
  );
}
