import { notFound } from "next/navigation";
import { PageHeader } from "@/components/ui";
import { signedImageUrls } from "@/lib/closet/images";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { currentSet, dropFolder, dropped, studioOpen } from "@/lib/studio/photos";
import { pathsOf } from "@/lib/studio/result";
import { failedBefore, setsLeft, viewSet } from "@/lib/studio/run";
import StudioPhotos from "./StudioPhotos";
import StudioPictures from "./StudioPictures";

export const metadata = { title: "Make my photos · valette" };

export default async function StudioPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user || !studioOpen(user.email)) notFound();

  const db = createAdminClient();
  const set = await currentSet(db, user.id);
  const making = set && set.status !== "checking" ? await viewSet(db, user.id, set.id) : null;
  const [photos, left, failed] = making ? [[], 0, false] : await Promise.all([set ? dropped(db, user.id, set.id) : [], setsLeft(db, user.id), set ? failedBefore(db, set.id) : false]);
  const urls = await signedImageUrls(supabase, making ? pathsOf(making) : photos.map((p) => p.path));

  return (
    <div className="space-y-6">
      <PageHeader
        back={{ href: "/profile#photos", label: "Profile" }}
        title="Make my photos"
        subtitle="Add a few everyday photos of you. We'll turn them into 8 clean full-body pictures, one from every side, for trying on outfits."
      />
      {making ? (
        <StudioPictures initial={making} initialUrls={urls} />
      ) : (
        <StudioPhotos
          folder={set ? dropFolder(user.id, set.id) : null}
          photos={photos.map((p) => ({ path: p.path, url: urls[p.path] ?? null, reading: p.reading }))}
          setsLeft={left}
          failed={failed}
        />
      )}
    </div>
  );
}
