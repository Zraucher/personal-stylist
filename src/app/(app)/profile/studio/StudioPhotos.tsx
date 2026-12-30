"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button, Card, Checkbox, Chip, ChipButton, ChipGroup, ConfirmButton, Notice, SectionTitle, Thumb } from "@/components/ui";
import { compressImage } from "@/lib/closet/compress";
import { CLOSET_BUCKET } from "@/lib/closet/images";
import { PageDropOverlay, usePageDrop } from "@/lib/page-drop";
import { createClient } from "@/lib/supabase/client";
import type { Hearing } from "@/lib/studio/angles";
import { guesses, isFace, looksComputerMade, MAX_PHOTOS, needs, type Checked } from "@/lib/studio/readings";
import { greyThumb, samePhoto } from "@/lib/studio/same-photo";
import { agreeAndStart, deleteStudioSet, itsARealPhoto, looksLikeMeNow, removeStudioPhoto } from "./actions";

type Photo = { path: string; url: string | null; reading: Checked | null };
/** `folder` is null until the person agrees. `failed`: the last start made no picture. */
type Props = { folder: string | null; photos: Photo[]; setsLeft: number; failed: boolean };

const FACING = { front: "facing you", three_quarter: "turned halfway", side: "side", back: "back" } as const;
const FRAMING = { full: "Head to feet", waist_up: "Waist up", face: "Face" } as const;
const EARS: Array<[Hearing, string]> = [["none", "No"], ["left", "Left ear"], ["right", "Right ear"], ["both", "Both ears"]];
const OFFLINE = "Couldn't reach Valette. Check your connection and try again.";

export default function StudioPhotos({ folder, photos, setsLeft, failed }: Props) {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [agreed, setAgreed] = useState(false);
  const [hearing, setHearing] = useState<Hearing>("none");
  const [busy, setBusy] = useState<string | null>(null);
  const [errors, setErrors] = useState<string[]>([]);

  /** One job at a time; a message per problem, and the page re-read either way. */
  const run = async (label: string, job: () => Promise<string[]>) => {
    if (busy) return;
    setBusy(label);
    setErrors([]);
    try {
      setErrors(await job());
    } catch {
      setErrors([OFFLINE]);
    } finally {
      setBusy(null);
      router.refresh();
    }
  };
  const act = (label: string, action: () => Promise<{ ok: true } | { ok: false; error: string }>) =>
    run(label, async () => {
      const r = await action();
      return r.ok ? [] : [r.error];
    });

  const check = async (): Promise<string[]> => {
    setBusy("Checking your photos. This takes up to a minute…");
    const res = await fetch("/api/studio/check", { method: "POST" });
    if (res.ok) return [];
    const { error } = (await res.json().catch(() => ({}))) as { error?: string };
    return [error ?? "We couldn't check your photos. Try again."];
  };

  const start = async (): Promise<string[]> => {
    const res = await fetch("/api/studio", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "start", hearing }) });
    if (res.ok) return [];
    const { error } = (await res.json().catch(() => ({}))) as { error?: string };
    return [error ?? "We couldn't start your pictures. Try again."];
  };

  const add = (files: File[]) =>
    run("Adding your photos…", async () => {
      const problems: string[] = [];
      const room = MAX_PHOTOS - photos.length;
      if (files.length > room) problems.push(`You can add up to ${MAX_PHOTOS} photos, so we took the first ${Math.max(0, room)}.`);
      const store = createClient().storage.from(CLOSET_BUCKET);
      const [small, had] = await Promise.all([
        Promise.all(files.slice(0, Math.max(0, room)).map(async (file) => ({ file, ...(await compressImage(file)) }))),
        Promise.all(
          photos.map(async (p) => {
            try {
              return [await greyThumb(await (await fetch(p.url!)).blob())];
            } catch {
              return []; // A photo we can't load just isn't compared.
            }
          })
        ),
      ]);
      const seen = had.flat();
      const fresh: typeof small = [];
      for (const s of small) {
        // The original came back: this browser can't open it. Redrawing is also what removes the location, so never send it as is.
        if (s.blob === s.file) {
          problems.push(`We couldn't open ${s.file.name}. Save it as a JPEG and add it again.`);
          continue;
        }
        const thumb = await greyThumb(s.blob);
        if (seen.some((t) => samePhoto(t, thumb))) {
          problems.push(`You already added ${s.file.name}, so we skipped it.`);
          continue;
        }
        seen.push(thumb);
        fresh.push(s);
      }
      const sent = await Promise.all(
        fresh.map(async ({ file, blob, type }) => {
          const { error } = await store.upload(`${folder}/${crypto.randomUUID()}.jpg`, blob, { contentType: type });
          if (error) problems.push(`Couldn't upload ${file.name}. Try again.`);
          return !error;
        })
      );
      return sent.some(Boolean) ? [...problems, ...(await check())] : problems;
    });

  const dragging = usePageDrop((files) => void add(files), !!folder && !busy);

  const messages = (
    <>
      {errors.length > 0 && (
        <Notice tone="error">
          {errors.map((e) => (
            <p key={e}>{e}</p>
          ))}
        </Notice>
      )}
      {busy && <Notice>{busy}</Notice>}
    </>
  );
  const deleteAll = (what: string) => (
    <ConfirmButton title={`Delete ${what}?`} body="This can't be undone. Photos already on your Profile stay." onConfirm={() => void act("Deleting…", deleteStudioSet)} disabled={!!busy}>
      Delete {what}
    </ConfirmButton>
  );

  if (!folder)
    return (
      <Card as="section" className="space-y-4">
        <SectionTitle>What to add</SectionTitle>
        <ul className="list-disc space-y-1.5 pl-5 text-[15px] leading-relaxed text-stone-700">
          <li>4 to 12 real photos with only you in them, not computer-made pictures.</li>
          <li>At least one from head to feet and one clear photo of your face.</li>
          <li>A side and a back photo if you have them, so we don&apos;t have to guess.</li>
          <li>Fitted clothes, no sunglasses, no filters.</li>
        </ul>
        <Checkbox
          checked={agreed}
          onChange={(e) => setAgreed(e.target.checked)}
          className="items-start! leading-relaxed text-stone-700"
          label="These are all photos of me, I'm 18 or older, and I agree to Valette and its AI providers (Anthropic and fal) using them to check my photos and make my pictures."
        />
        <p className="text-sm leading-relaxed text-stone-600">
          Your photos stay private to you, and you can delete them here at any time. See our{" "}
          <Link href="/privacy" className="font-medium text-stone-700 underline underline-offset-2 hover:text-stone-900">
            privacy page
          </Link>
          .
        </p>
        {messages}
        <Button type="button" variant="primary" disabled={!agreed || !!busy} onClick={() => void act("Starting…", () => agreeAndStart(agreed))}>
          Agree and continue
        </Button>
      </Card>
    );

  const readings = photos.flatMap((p) => p.reading ?? []);
  const unread = photos.length - readings.length;
  const missing = needs(readings);
  const guessed = guesses(readings);
  const faces = readings.filter(isFace).length;

  return (
    <div className="space-y-5">
      {dragging && <PageDropOverlay label="Drop your photos" />}
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        aria-hidden="true"
        tabIndex={-1}
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = "";
          if (files.length) void add(files);
        }}
      />

      <Card as="section" className="space-y-4">
        <SectionTitle>{photos.length ? `Your photos (${photos.length} of ${MAX_PHOTOS})` : "Add your photos"}</SectionTitle>
        {messages}
        {!busy && photos.length > 0 && unread === 0 && (
          <Notice tone={missing.length ? "warn" : "success"}>
            {missing.length ? (
              <>
                <p className="font-semibold">Still needed</p>
                <ul className="list-disc pl-5">
                  {missing.map((m) => (
                    <li key={m}>{m}</li>
                  ))}
                </ul>
              </>
            ) : (
              <p>Your photos are ready.{setsLeft ? " Next, we'll make two front pictures and you pick the one that looks most like you." : " You've made 2 sets in the last 30 days, so you can't start another yet. Your photos will stay here."}</p>
            )}
          </Notice>
        )}
        {!busy && !unread && !missing.length && guessed.length > 0 && <p className="text-sm text-stone-600">Optional: with no {guessed.join(" or ")} photo, we&apos;ll have to guess what you look like from there.</p>}

        {!busy && !errors.length && failed && !missing.length && <Notice tone="warn">Your last try didn&apos;t make any pictures, so it didn&apos;t count as one of your sets. Try again.</Notice>}

        {!unread && !missing.length && setsLeft > 0 && (
          <div className="space-y-2">
            <p className="text-[15px] font-medium text-stone-800">Do you wear a hearing aid?</p>
            <ChipGroup label="Do you wear a hearing aid?">
              {EARS.map(([value, label]) => (
                <ChipButton key={value} selected={hearing === value} disabled={!!busy} onClick={() => setHearing(value)}>
                  {label}
                </ChipButton>
              ))}
            </ChipGroup>
            <p className="text-sm text-stone-600">It may not show from the front, so we ask to get your side and back pictures right. We delete your answer with the set.</p>
          </div>
        )}

        <div className="flex flex-wrap gap-2">
          {!unread && !missing.length && setsLeft > 0 && (
            <Button type="button" variant="primary" disabled={!!busy} onClick={() => void run("Starting your pictures…", start)}>
              Make my pictures
            </Button>
          )}
          {photos.length < MAX_PHOTOS && (
            <Button type="button" variant={unread || !missing.length ? "secondary" : "primary"} disabled={!!busy} onClick={() => fileRef.current?.click()}>
              {photos.length ? "Add more photos" : "Choose photos"}
            </Button>
          )}
          {unread > 0 && (
            <Button type="button" variant="primary" disabled={!!busy} onClick={() => void run("Checking…", check)}>
              Check {unread === 1 ? "1 photo" : `${unread} photos`}
            </Button>
          )}
        </div>
        {!unread && !missing.length && setsLeft > 0 && (
          <p className="text-sm text-stone-600">{setsLeft === 1 ? "This uses your last set for now. You get 2 every 30 days." : "This uses 1 of your 2 sets for the next 30 days."}</p>
        )}
        <p className="hidden text-xs text-stone-500 [@media(pointer:fine)]:block">You can also drop photos anywhere on this page.</p>

        {photos.length > 0 && (
          <ul className="grid grid-cols-2 gap-x-3 gap-y-5 sm:grid-cols-4">
            {photos.map((p, i) => {
              const r = p.reading;
              return (
                <li key={p.path} className="space-y-2">
                  <Thumb
                    src={p.url}
                    alt={`Your photo ${i + 1}`}
                    badge={
                      <span className="absolute left-1.5 top-1.5">
                        <Chip tone="overlay">{!r ? "Not checked" : r.problem ? "Can't use" : "Good"}</Chip>
                      </span>
                    }
                  />
                  {r && <p className="text-xs leading-relaxed text-stone-600">{r.problem ?? `${FRAMING[r.framing]}, ${FACING[r.facing]}`}</p>}
                  <div className="flex flex-wrap items-center gap-1">
                    {r && isFace(r) && faces > 1 && (
                      <ChipButton selected={r.newest} disabled={!!busy} onClick={() => void act("Saving…", () => looksLikeMeNow(p.path))}>
                        Looks like me now
                      </ChipButton>
                    )}
                    {r && looksComputerMade(r) && (
                      <Button type="button" variant="secondary" size="sm" disabled={!!busy} onClick={() => void act("Saving…", () => itsARealPhoto(p.path))}>
                        It&apos;s a real photo<span className="sr-only">: photo {i + 1}</span>
                      </Button>
                    )}
                    <Button type="button" variant="quiet" size="sm" disabled={!!busy} onClick={() => void act("Removing…", () => removeStudioPhoto(p.path))}>
                      Remove<span className="sr-only"> photo {i + 1}</span>
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      <p className="text-sm text-stone-600">We delete these photos 7 days after you last change them here.</p>
      {deleteAll("all of these photos")}
    </div>
  );
}
