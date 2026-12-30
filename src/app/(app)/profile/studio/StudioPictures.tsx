"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Button, Card, Chip, ChipButton, ChipGroup, ConfirmButton, Notice, SectionTitle, Skeleton, Thumb } from "@/components/ui";
import type { Angle, Wrong } from "@/lib/studio/angles";
import type { Tile } from "@/lib/studio/result";
import type { StudioView } from "@/lib/studio/run";
import { deleteStudioSet } from "./actions";
import StudioSave from "./StudioSave";

type Urls = Record<string, string>;
type Result = { ok: true } | { ok: false; error: string };

const OFFLINE = "Couldn't reach Valette. Your pictures are still being made, and we'll keep trying.";
const LOOK_EVERY_MS = 4000;

const NAME: Record<Angle, string> = {
  "000": "Front",
  "045": "Halfway, facing right",
  "090": "Side, facing right",
  "135": "Back, turned right",
  "180": "Back",
  "225": "Back, turned left",
  "270": "Side, facing left",
  "315": "Halfway, facing left",
};
const WRONG: Array<[Wrong, string]> = [
  ["face", "Face"],
  ["hair", "Hair or beard"],
  ["body", "Body shape"],
  ["skin", "Skin tone"],
  ["pose", "Pose or angle"],
];

/** Asks what's off, then makes one more. Naming a reason is optional. */
function RedoButton({ label, name, left, disabled, onRedo }: { label: string; name?: string; left: number; disabled: boolean; onRedo: (wrong: Wrong | null) => void }) {
  const [wrong, setWrong] = useState<Wrong | null>(null);
  return (
    <ConfirmButton
      title="What's off?"
      body={
        <div className="space-y-3">
          <ChipGroup label="What's off">
            {WRONG.map(([id, text]) => (
              <ChipButton key={id} selected={wrong === id} onClick={() => setWrong(wrong === id ? null : id)}>
                {text}
              </ChipButton>
            ))}
          </ChipGroup>
          <p>
            Pick the closest one so the next try can fix it. You have {left} {left === 1 ? "redo" : "redos"} left for this set.
          </p>
        </div>
      }
      confirmLabel="Make it again"
      confirmTone="neutral"
      variant={name ? "quiet" : "secondary"}
      disabled={disabled}
      onConfirm={() => {
        onRedo(wrong);
        setWrong(null);
      }}
    >
      {label}
      {name && <span className="sr-only">: {name}</span>}
    </ConfirmButton>
  );
}

function Picture({ tile, url, alt }: { tile: Tile; url?: string; alt: string }) {
  if (tile.making && !tile.path) return <Skeleton className="aspect-[2/3] w-full rounded-thumb!" />;
  if (!tile.path) return <div className="flex aspect-[2/3] w-full items-center justify-center rounded-thumb bg-inset p-3 text-center text-sm text-stone-600">This one didn&apos;t work</div>;
  const badge = tile.making ? "Making it again" : tile.problem ? "Check this one" : null;
  return (
    <Thumb
      src={url}
      alt={alt}
      className="aspect-[2/3]!"
      badge={
        badge && (
          <span className="absolute left-1.5 top-1.5">
            <Chip tone="overlay">{badge}</Chip>
          </span>
        )
      }
    />
  );
}

/** From the first front picture to the finished 8. Asks for progress while anything is being made. */
export default function StudioPictures({ initial, initialUrls }: { initial: StudioView; initialUrls: Urls }) {
  const router = useRouter();
  const [view, setView] = useState(initial);
  const [urls, setUrls] = useState(initialUrls);
  const [picked, setPicked] = useState<string | null>(null);
  /** The try on screen for an angle, when it isn't the newest. */
  const [back, setBack] = useState<Partial<Record<Angle, string>>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [offline, setOffline] = useState(false);

  const take = (next: { view: StudioView; urls: Urls }) => {
    // Back at the photos: the page shows a different screen.
    if (next.view.status === "checking") return router.refresh();
    setView(next.view);
    // Links are signed anew each time; keep the ones on screen so pictures don't load twice.
    setUrls((had) => ({ ...next.urls, ...had }));
  };

  useEffect(() => {
    if (!view.working || busy) return;
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    const look = async () => {
      try {
        const res = await fetch("/api/studio", { cache: "no-store" });
        const body = await res.json();
        if (stop) return;
        if (res.ok) {
          setOffline(false);
          take(body);
        } else if (res.status < 500) return setError(body.error); // Signed out, or the set is gone: asking again won't help.
      } catch {
        if (stop) return;
        setOffline(true);
      }
      timer = setTimeout(look, LOOK_EVERY_MS);
    };
    timer = setTimeout(look, LOOK_EVERY_MS);
    return () => {
      stop = true;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- take only uses setters and the router
  }, [view.working, busy]);

  const run = async (label: string, job: () => Promise<Result>) => {
    if (busy) return;
    setBusy(label);
    setError(null);
    try {
      const r = await job();
      if (!r.ok) setError(r.error);
    } catch {
      setError("Couldn't reach Valette. Check your connection and try again.");
    } finally {
      setBusy(null);
    }
  };
  const post = (label: string, body: object) =>
    run(label, async () => {
      const res = await fetch("/api/studio", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const got = await res.json().catch(() => ({}));
      if (!res.ok) return { ok: false, error: got.error ?? "Something went wrong. Try again." };
      take(got);
      return { ok: true };
    });

  const choosing = view.status === "front";
  const ready = view.fronts.filter((f) => f.path);
  const redoing = choosing && ready.length > 0 && view.working;
  const angles = view.angles.map((a) => ({ ...a, ...a.versions.find((v) => v.id === back[a.angle]) }));
  const turned = angles.filter((a) => a.angle !== "000");
  const done = turned.filter((a) => a.path && !a.making).length;
  const failed = turned.filter((a) => a.failed && !a.path).length;
  // Fronts that didn't work only matter while they're the newest news.
  const fronts = view.fronts.filter((f, i) => !f.failed || i === view.fronts.length - 1);

  const title = choosing ? (ready.length ? "Which looks most like you?" : "Making your front pictures") : view.working ? "Making your pictures" : "Your 8 pictures";
  const news = busy
    ? busy
    : choosing
      ? !ready.length
        ? "We're making two front pictures for you to choose from. This takes a minute or two."
        : redoing
          ? "Making another front. This takes a minute or two."
          : null
      : view.working
        ? view.status === "angles"
          ? `${done} of 7 done. This takes a minute or two.`
          : "Making it again. This takes about a minute."
        : null;

  return (
    <div className="space-y-5">
      <Card as="section" className="space-y-4">
        <SectionTitle>{title}</SectionTitle>
        {error && <Notice tone="error">{error}</Notice>}
        {offline && <Notice tone="warn">{OFFLINE}</Notice>}
        {news && (
          <Notice>
            {news}
            {view.working && !busy && " You can close the app, and we'll keep going."}
          </Notice>
        )}
        {!view.working && !choosing && failed > 0 && (
          <Notice tone="warn">
            {failed === 1 ? "One picture didn't work." : `${failed} pictures didn't work.`} Tap &ldquo;Make it&rdquo; to try again. Failed ones don&apos;t use up a redo.
          </Notice>
        )}

        {choosing ? (
          <>
            {ready.length > 0 && <p className="text-[15px] leading-relaxed text-stone-600">Look at the face, hair, skin tone and body shape. The other 7 pictures are made from the one you pick.</p>}
            <ul className="grid grid-cols-2 gap-x-3 gap-y-5 sm:grid-cols-4">
              {fronts.map((f, i) => (
                <li key={f.id ?? `front-${i}`} className="space-y-2">
                  <Picture tile={f} url={f.path ? urls[f.path] : undefined} alt={`Front picture ${i + 1}`} />
                  {f.problem && <p className="text-xs leading-relaxed text-stone-600">{f.problem}</p>}
                  {f.id && (
                    <ChipButton selected={picked === f.id} disabled={!!busy} onClick={() => setPicked(f.id)}>
                      Looks like me<span className="sr-only">: front picture {i + 1}</span>
                    </ChipButton>
                  )}
                </li>
              ))}
            </ul>
            {ready.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <Button type="button" variant="primary" disabled={!picked || !!busy} onClick={() => void post("Starting the other 7…", { action: "pick", shot: picked })}>
                  Make the other 7
                </Button>
                {view.redosLeft > 0 && (
                  <RedoButton label="None look like me" left={view.redosLeft} disabled={!!busy || view.working} onRedo={(wrong) => void post("Starting…", { action: "redo", angle: "000", wrong })} />
                )}
              </div>
            )}
          </>
        ) : (
          <>
            <ul className="grid grid-cols-2 gap-x-3 gap-y-5 sm:grid-cols-4">
              {angles.map((a) => (
                <li key={a.angle} className="space-y-1.5">
                  <Picture tile={a} url={a.path ? urls[a.path] : undefined} alt={NAME[a.angle]} />
                  <p className="text-sm font-medium text-stone-800">{NAME[a.angle]}</p>
                  {a.problem && !a.making && <p className="text-xs leading-relaxed text-stone-600">{a.problem}</p>}
                  {a.failed && a.path && <p className="text-xs leading-relaxed text-stone-600">The last try didn&apos;t work, so this is the one before.</p>}
                  {view.status === "review" && !a.making && a.versions.length > 1 && (
                    <ChipGroup label={`Which try to use: ${NAME[a.angle]}`}>
                      {a.versions.map((v, i) => (
                        <ChipButton key={v.id} selected={v.id === a.id} disabled={!!busy} onClick={() => setBack((had) => ({ ...had, [a.angle]: v.id }))}>
                          <span className="sr-only">Try </span>
                          {i + 1}
                        </ChipButton>
                      ))}
                    </ChipGroup>
                  )}
                  {view.status === "review" &&
                    a.angle !== "000" &&
                    view.redosLeft > 0 &&
                    (a.path ? (
                      <RedoButton label="Redo" name={NAME[a.angle]} left={view.redosLeft} disabled={!!busy || a.making} onRedo={(wrong) => {
                          // Its new try is the one to show when it arrives.
                          setBack((had) => ({ ...had, [a.angle]: undefined }));
                          void post("Starting…", { action: "redo", angle: a.angle, wrong, from: a.id });
                        }}
                      />
                    ) : (
                      <Button type="button" variant="secondary" size="sm" disabled={!!busy || a.making} onClick={() => void post("Starting…", { action: "redo", angle: a.angle, wrong: null })}>
                        Make it<span className="sr-only">: {NAME[a.angle]}</span>
                      </Button>
                    ))}
                </li>
              ))}
            </ul>
          </>
        )}
      </Card>

      {view.status === "review" && <StudioSave tiles={angles} names={NAME} urls={urls} spots={view.spots} disabled={view.working || !!busy} />}

      <p className="text-sm text-stone-600">We delete an open set 7 days after you last change it.</p>
      {!view.working && (
        <ConfirmButton
          title="Delete this set?"
          body="This deletes these pictures and the photos you added for them, and it still counts as one of your sets. Photos already on your Profile stay. This can't be undone."
          disabled={!!busy}
          onConfirm={() =>
            void run("Deleting…", async () => {
              const r = await deleteStudioSet();
              if (r.ok) router.refresh();
              return r;
            })
          }
        >
          Delete this set
        </ConfirmButton>
      )}
    </div>
  );
}
