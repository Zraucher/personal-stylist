"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { compressImage } from "@/lib/closet/compress";
import { CLOSET_BUCKET } from "@/lib/closet/images";
import { PageDropOverlay, usePageDrop } from "@/lib/page-drop";
import { PHOTO_GROUPS } from "@/lib/profile/photo-slots";
import { removePhotoSlot, savePhotoSlot } from "./actions";
import { ButtonLink, Card, Chip, ConfirmButton, Notice, SectionTitle } from "@/components/ui";

type Props = { urls: Record<string, string>; /** Spots whose picture came from the photo studio. */ made: string[]; /** Show the way in to making a full set. */ studio: boolean };

/** Faint figure outline for an empty slot. */
function FigureOutline() {
  return (
    <svg viewBox="0 0 40 50" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="h-auto w-1/3 text-stone-300">
      <circle cx="20" cy="13" r="6" />
      <path d="M8 46v-9c0-6.5 5.4-11 12-11s12 4.5 12 11v9" />
    </svg>
  );
}

export default function ProfilePhotos({ urls, made, studio }: Props) {
  const router = useRouter();
  const [active, setActive] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [local, setLocal] = useState<Record<string, string>>({});
  const fileRef = useRef<HTMLInputElement>(null);
  const pickFor = useRef<string | null>(null);

  const upload = async (slot: string, file: File | undefined | null) => {
    if (!file || !file.type.startsWith("image/")) return;
    setError(null);
    setBusy(slot);
    try {
      const supabase = createClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) throw new Error("You're signed out. Sign in again to save this.");
      const { blob, type } = await compressImage(file);
      const ext = type === "image/png" ? "png" : type === "image/webp" ? "webp" : "jpg";
      const path = `${user.id}/profile/${crypto.randomUUID()}.${ext}`;
      const { error: upErr } = await supabase.storage.from(CLOSET_BUCKET).upload(path, blob, { contentType: type, upsert: false });
      if (upErr) throw new Error("Couldn't upload that photo. Try again.");
      const r = await savePhotoSlot(slot, path);
      if (!r.ok) {
        await supabase.storage.from(CLOSET_BUCKET).remove([path]);
        throw new Error(r.error);
      }
      setLocal((s) => {
        if (s[slot]?.startsWith("blob:")) URL.revokeObjectURL(s[slot]);
        return { ...s, [slot]: URL.createObjectURL(blob) };
      });
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't upload that photo. Try again.");
    } finally {
      setBusy(null);
    }
  };

  const remove = async (slot: string) => {
    setBusy(slot);
    const r = await removePhotoSlot(slot);
    setBusy(null);
    if (!r.ok) {
      setError(r.error);
      return;
    }
    setLocal((s) => {
      const copy = { ...s };
      delete copy[slot];
      return copy;
    });
    router.refresh();
  };

  // Paste an image to put it in the highlighted slot.
  const uploadRef = useRef(upload);
  useEffect(() => {
    uploadRef.current = upload;
  });
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      if (!active) return;
      const file = Array.from(e.clipboardData?.files ?? []).find((f) => f.type.startsWith("image/"));
      if (!file) return;
      e.preventDefault();
      void uploadRef.current(active, file);
    };
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  }, [active]);
  // A drop off the frames goes into the selected one; without one it is ignored (the browser won't open it).
  const dragging = usePageDrop((fs) => {
    if (active) void uploadRef.current(active, fs[0]);
  });

  const src = (slot: string) => local[slot] ?? urls[slot];

  return (
    <Card as="section" id="photos" className="scroll-mt-20 space-y-3">
      {dragging && active && <PageDropOverlay label="Drop into the selected frame" />}
      <SectionTitle
        action={
          studio && (
            <ButtonLink href="/profile/studio" size="sm">
              Make my photos
            </ButtonLink>
          )
        }
      >
        Photos of you
      </SectionTitle>
      <p className="text-sm leading-relaxed text-stone-600">Private photos for future outfit mock-ups. A plain background and fitted clothes work best.</p>
      <p className="hidden text-xs text-stone-500 [@media(pointer:fine)]:block">Click a frame to choose a photo, drop a file on it, or select it and then paste or drop anywhere.</p>
      {error && <Notice tone="error">{error}</Notice>}

      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        className="hidden"
        aria-hidden="true"
        tabIndex={-1}
        onChange={(e) => {
          if (pickFor.current) void upload(pickFor.current, e.target.files?.[0]);
          e.target.value = "";
        }}
      />

      <div className="space-y-5 pt-1">
        {PHOTO_GROUPS.map((g) => (
          <div key={g.title}>
            <h3 className="mb-2 font-display text-base font-bold">{g.title}</h3>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {g.slots.map((s) => {
                const url = src(s.id);
                const isActive = active === s.id;
                return (
                  <div key={s.id} className="space-y-1.5">
                    <div
                      onDragOver={(e) => {
                        if (Array.from(e.dataTransfer.types).includes("Files")) {
                          e.preventDefault();
                          setOver(s.id);
                        }
                      }}
                      onDragLeave={() => setOver((o) => (o === s.id ? null : o))}
                      onDrop={(e) => {
                        e.preventDefault();
                        setOver(null);
                        setActive(s.id);
                        void upload(s.id, e.dataTransfer.files[0]);
                      }}
                      className={
                        "relative aspect-[4/5] overflow-hidden rounded-thumb bg-inset transition-shadow duration-200 ease-soft " +
                        (over === s.id ? "ring-2 ring-stone-900" : isActive ? "ring-[1.5px] ring-stone-900" : "ring-1 ring-inset ring-line")
                      }
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setActive(s.id);
                          pickFor.current = s.id;
                          fileRef.current?.click();
                        }}
                        disabled={busy === s.id}
                        aria-busy={busy === s.id || undefined}
                        aria-label={url ? `Replace ${g.title} ${s.label} photo` : `Add ${g.title} ${s.label} photo`}
                        title={s.hint}
                        className="block h-full w-full rounded-thumb"
                      >
                        {url ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={url} alt={`${g.title} ${s.label}`} loading="lazy" className="h-full w-full object-cover" />
                        ) : (
                          <span className="flex h-full flex-col items-center justify-center gap-2 px-2 text-center text-xs font-medium text-stone-500">
                            {busy !== s.id && <FigureOutline />}
                            {busy === s.id ? "Uploading…" : "Add photo"}
                          </span>
                        )}
                        {busy === s.id && url && (
                          <span className="absolute inset-x-0 bottom-2 flex justify-center">
                            <Chip tone="overlay">Uploading…</Chip>
                          </span>
                        )}
                      </button>
                      {url && busy !== s.id && !local[s.id] && made.includes(s.id) && (
                        <span className="pointer-events-none absolute bottom-1.5 left-1.5">
                          <Chip tone="overlay">Made by Valette</Chip>
                        </span>
                      )}
                      {url && busy !== s.id && (
                        <ConfirmButton
                          title="Remove this photo?"
                          body="This can't be undone."
                          confirmLabel="Remove"
                          onConfirm={() => void remove(s.id)}
                          variant="quiet"
                          className="absolute right-1.5 top-1.5 size-8 bg-ink/75! px-0! text-base! text-[#fbf7f2]! backdrop-blur-sm hover:bg-ink/90!"
                        >
                          <span aria-hidden="true">×</span>
                          <span className="sr-only">Remove {s.label}</span>
                        </ConfirmButton>
                      )}
                    </div>
                    <p className="text-xs text-stone-600">{s.label}</p>
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </Card>
  );
}
