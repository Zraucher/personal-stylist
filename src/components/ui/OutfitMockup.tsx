"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import ItemPlaceholder from "@/lib/closet/placeholder";
import { layout, type Box, type MockupMode } from "@/lib/outfit/mockup";
import type { View, Views } from "@/lib/tryon/steps";
import { Button } from "./Button";
import { ChipButton, ChipGroup } from "./Chip";
import { Segmented } from "./Segmented";
import { cx } from "./cx";
import type { StripItem } from "./Outfit";

const BG: Record<MockupMode, string> = { flatlay: "#f1ebe1", ghost: "#ffffff" };

const load = (src: string) =>
  new Promise<HTMLImageElement | null>((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });

/** A store photo the canvas can read: straight from the store, else through our server when the store blocks other sites. */
const loadPiece = async (it: StripItem) => (it.url ? (await load(it.url)) ?? (it.product ? await load(`/api/closet/${it.id}/photo`) : null) : null);

/** A piece with no photo: its on-screen silhouette as an image, with CSS colours written out so it draws the same off the page. */
const loadSilhouette = (board: HTMLElement | null, i: number) => {
  const svg = board?.querySelector<SVGSVGElement>(`[data-piece="${i}"] svg`);
  if (!svg) return Promise.resolve(null);
  const root = getComputedStyle(document.documentElement);
  const copy = svg.cloneNode(true) as SVGSVGElement;
  copy.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  copy.setAttribute("width", "400");
  copy.setAttribute("height", "400");
  const text = new XMLSerializer().serializeToString(copy).replace(/var\((--[\w-]+)\)/g, (_, v: string) => root.getPropertyValue(v).trim() || "#d6d3d1");
  return load(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(text)}`);
};

/** The same picture as a 1080x1350 PNG, for sharing or saving. */
async function renderPng(items: StripItem[], boxes: Array<Box | null>, mode: MockupMode, board: HTMLElement | null): Promise<Blob | null> {
  const W = 1080, H = 1350;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.fillStyle = BG[mode];
  ctx.fillRect(0, 0, W, H);
  const imgs = await Promise.all(items.map(async (it, i) => (await loadPiece(it)) ?? (it.url ? null : await loadSilhouette(board, i))));
  const order = items.map((_, i) => i).filter((i) => boxes[i] && imgs[i]).sort((a, b) => boxes[a]!.z - boxes[b]!.z);
  ctx.globalCompositeOperation = "multiply";
  for (const i of order) {
    const b = boxes[i]!, img = imgs[i]!;
    const bw = (b.w / 100) * W, bh = (b.h / 100) * H;
    const s = Math.min(bw / img.naturalWidth, bh / img.naturalHeight); // object-contain
    const dw = img.naturalWidth * s, dh = img.naturalHeight * s;
    ctx.save();
    ctx.translate((b.x / 100) * W + bw / 2, (b.y / 100) * H + bh / 2);
    ctx.rotate((b.rotate * Math.PI) / 180);
    ctx.drawImage(img, -dw / 2, -dh / 2, dw, dh);
    ctx.restore();
  }
  return new Promise((r) => canvas.toBlob(r, "image/png"));
}

const ShareIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M12 3v12M7 8l5-5 5 5M5 14v5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5" />
  </svg>
);
const SaveIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M12 3v12M7 10l5 5 5-5M5 21h14" />
  </svg>
);

/** The picture of the person wearing the outfit: `url` null until it's made. `views`: the side and back, for the photos they have. */
export type OnMe = { url: string | null; views?: Views; needsPhoto: boolean };
type Made = { url?: string; views?: Views; error?: string; needsPhoto?: boolean };
type Angle = "front" | View;
const ANGLES: Array<{ value: Angle; label: string; seen: string }> = [
  { value: "front", label: "Front", seen: "" },
  { value: "side", label: "Side", seen: ", from the side" },
  { value: "back", label: "Back", seen: ", from behind" },
];

const pictureKey = (items: StripItem[]) => items.map((i) => i.id).join();
const making = new Map<string, Promise<Made>>();
/**
 * Make the picture on our server; one already made comes straight back, free. Leaving the page and returning joins the same call.
 * shortcut: reloading mid-way can pay for a second picture (10 a day at most); a saved "being made" mark is the upgrade.
 */
function makeOnMe(items: StripItem[], angle: Angle): Promise<Made> {
  const ids = items.map((i) => i.id);
  const key = `${pictureKey(items)}|${angle}`;
  const running = making.get(key);
  if (running) return running;
  const call = (async (): Promise<Made> => {
    try {
      const res = await fetch("/api/tryon", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ itemIds: ids, view: angle === "front" ? undefined : angle }) });
      const json = (await res.json().catch(() => ({}))) as { url?: string; views?: Views; error?: string };
      return json.url ? { url: json.url, views: json.views } : { error: json.error ?? "We couldn't make the picture. Try again.", needsPhoto: res.status === 409 };
    } catch {
      return { error: "We couldn't make the picture. Check your connection and try again." };
    } finally {
      making.delete(key);
    }
  })();
  making.set(key, call);
  return call;
}

/** The pictures of the person in this outfit: which are made, which one shows, and making another. */
function useOnMe(items: StripItem[], start?: OnMe | null) {
  const key = pictureKey(items);
  const [urls, setUrls] = useState<Partial<Record<Angle, string | null>>>({ ...start?.views, front: start?.url });
  const [angle, setAngle] = useState<Angle>("front");
  const [busy, setBusy] = useState<Angle | null>(() => ANGLES.find((a) => making.has(`${key}|${a.value}`))?.value ?? null);
  const [failed, setFailed] = useState<Made | null>(null);
  const finish = (a: Angle, r: Made) => {
    setBusy(null);
    if (!r.url) return setFailed(r);
    setUrls((u) => ({ ...u, ...r.views, [a]: r.url }));
    setAngle(a);
  };
  // Back on the page while a picture is still being made: wait for it instead of offering to pay for another.
  useEffect(() => {
    let live = true;
    for (const { value } of ANGLES) making.get(`${key}|${value}`)?.then((r) => live && finish(value, r));
    return () => {
      live = false;
    };
  }, [key]);
  const make = (a: Angle) => {
    setBusy(a);
    setFailed(null);
    makeOnMe(items, a).then((r) => finish(a, r));
  };
  const shown = urls.front ? (urls[angle] ?? urls.front) : undefined;
  return { urls, angle, setAngle, busy, failed, make, shown, alt: `You wearing ${items.map((i) => i.name).join(", ")}${ANGLES.find((a) => a.value === angle)!.seen}` };
}

/** Under a made picture: turn to the side or back. One not made yet is made when it's tapped. */
function Turn({ me }: { me: ReturnType<typeof useOnMe> }) {
  const choices = ANGLES.filter((a) => a.value in me.urls);
  const toMake = choices.filter((a) => !me.urls[a.value]).map((a) => a.label);
  return (
    <div className="space-y-2 text-center text-xs text-stone-600">
      {choices.length > 1 && (
        <ChipGroup label="View" className="justify-center">
          {choices.map(({ value, label }) => (
            <ChipButton key={value} selected={me.angle === value} aria-busy={me.busy === value || undefined} disabled={!!me.busy && !me.urls[value]} onClick={() => (me.urls[value] ? me.setAngle(value) : me.make(value))}>
              {label}
            </ChipButton>
          ))}
        </ChipGroup>
      )}
      <div aria-live="polite" className="space-y-2">
        {me.busy ? (
          <p>Making the {me.busy} view… (up to a minute)</p>
        ) : me.failed ? (
          <p role="alert" className="text-sm">
            {me.failed.error} {me.failed.needsPhoto && <AddPhoto />}
          </p>
        ) : (
          toMake.length > 0 && <p>Tap {toMake.join(" or ")} to see it from there. Each takes up to a minute.</p>
        )}
        <p>Made with AI, so fit and color can differ a little.{me.angle === "back" && " The backs of your clothes are our best guess."}</p>
      </div>
    </div>
  );
}

const AddPhoto = () => (
  <Link href="/profile#photos" className="tap font-semibold underline underline-offset-2">
    Add your photo
  </Link>
);

/**
 * The whole look as one picture: a flat lay on a board, or a ghost model (pieces stacked as if worn).
 * shortcut: store photos on white blend into the canvas; a person's own photos keep their background. Cut-outs need a background-removal step.
 * With `me` it opens on the person wearing it, or on the ghost model with a "See it on me" button until that picture is made.
 */
export function OutfitMockup({ items, className, initialMode = "flatlay", me }: { items: StripItem[]; className?: string; initialMode?: MockupMode; me?: OnMe | null }) {
  const [view, setView] = useState<MockupMode | "me">(me ? "me" : initialMode);
  const mode = view === "me" ? "ghost" : view;
  const worn = useOnMe(items, me);
  const pictured = view === "me" ? worn.shown : undefined;
  const boxes = layout(items, mode);
  const left = boxes.filter((b) => !b).length;
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const board = useRef<HTMLDivElement>(null);

  const out = async (how: "share" | "save") => {
    setBusy(true);
    setNote(null);
    try {
      const blob = pictured ? await fetch(pictured).then((r) => (r.ok ? r.blob() : null)) : await renderPng(items, boxes, mode, board.current);
      if (!blob) throw new Error("render");
      const file = new File([blob], `valette-outfit.${blob.type === "image/jpeg" ? "jpg" : "png"}`, { type: blob.type || "image/png" });
      if (how === "share" && navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], title: "My outfit" }).catch((e: unknown) => {
          if (!(e instanceof DOMException && e.name === "AbortError")) throw e;
        });
      } else {
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = file.name;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
        if (how === "share") setNote("This browser can't share pictures, so we saved it instead.");
      }
    } catch {
      setNote("Couldn't make the picture. Try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={cx("space-y-2", className)}>
      <Segmented
        label="Mockup"
        value={view}
        onChange={setView}
        options={[
          ...(me ? [{ value: "me" as const, label: "On me" }] : []),
          { value: "flatlay", label: "Flat lay" },
          { value: "ghost", label: "Ghost model" },
        ]}
      />
      {pictured ? (
        // eslint-disable-next-line @next/next/no-img-element -- a signed private URL
        <img src={pictured} alt={worn.alt} className="mx-auto aspect-[4/5] w-full max-w-sm rounded-card bg-inset object-contain ring-1 ring-line" />
      ) : (
        <div
          ref={board}
          role="img"
          aria-label={`${mode === "ghost" ? "Ghost model" : "Flat lay"} of ${items.map((i) => i.name).join(", ")}`}
          className={cx("relative mx-auto aspect-[4/5] w-full max-w-sm overflow-hidden rounded-card ring-1 ring-line", mode === "ghost" ? "bg-[#ffffff]" : "bg-[#f1ebe1]")}
        >
          {items.map((it, i) => {
            const b = boxes[i];
            if (!b) return null;
            return (
              <div
                key={it.id + i}
                data-piece={i}
                aria-hidden="true"
                className="absolute transition-all duration-300 ease-soft motion-reduce:transition-none"
                style={{ left: `${b.x}%`, top: `${b.y}%`, width: `${b.w}%`, height: `${b.h}%`, zIndex: b.z, transform: `rotate(${b.rotate}deg)` }}
              >
                {it.url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={it.url}
                    alt=""
                    referrerPolicy={it.product ? "no-referrer" : undefined}
                    className="h-full w-full object-contain mix-blend-multiply"
                  />
                ) : (
                  // No photo: the silhouette alone, sized to its spot, without the thumbnail's background.
                  <div className="h-full w-full [&>div]:bg-transparent [&_svg]:h-full [&_svg]:w-full">
                    <ItemPlaceholder category={it.category} subcategory={it.subcategory} colors={it.colors} label="" />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
      {pictured && <Turn me={worn} />}
      {view === "me" && !pictured && (
        <div aria-live="polite" className="text-center text-sm text-stone-600">
          {worn.busy ? (
            <p>Dressing you in this outfit… (up to a minute)</p>
          ) : me?.needsPhoto || worn.failed?.needsPhoto ? (
            <p>
              Want to see it on you? Add a full-body photo. <AddPhoto />
            </p>
          ) : (
            <div className="space-y-2">
              {worn.failed ? <p role="alert">{worn.failed.error}</p> : <p>Happy with the pieces? See the outfit on you.</p>}
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => worn.make("front")}
              >
                See it on me
              </Button>
            </div>
          )}
        </div>
      )}
      <div className="flex justify-center gap-2">
        <Button type="button" size="sm" variant="quiet" disabled={busy} onClick={() => out("share")} aria-label="Share this picture" title="Share">
          <ShareIcon />
        </Button>
        <Button type="button" size="sm" variant="quiet" disabled={busy} onClick={() => out("save")} aria-label="Save this picture" title="Save image">
          <SaveIcon />
        </Button>
      </div>
      <p role="status" aria-live="polite" className="text-center text-xs text-stone-600 empty:hidden">
        {note}
      </p>
      {left > 0 && !pictured && <p className="text-center text-xs text-stone-500">{left === 1 ? "One more piece" : `${left} more pieces`} didn&apos;t fit in the picture.</p>}
    </div>
  );
}

/** "See it on me": the outfit on the person's full-body Profile photo, made on our server. */
function TryOn({ items }: { items: StripItem[] }) {
  const me = useOnMe(items);
  return (
    <div className="space-y-2 pt-3">
      {me.shown ? (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element -- a signed private URL */}
          <img src={me.shown} alt={me.alt} className="mx-auto aspect-[2/3] w-full max-w-sm rounded-card object-cover ring-1 ring-line" />
          <Turn me={me} />
        </>
      ) : (
        <div className="flex justify-center">
          <Button type="button" size="sm" variant="secondary" disabled={!!me.busy} aria-busy={!!me.busy || undefined} onClick={() => me.make("front")}>
            {me.busy ? "Dressing you… (up to a minute)" : "See it on me"}
          </Button>
        </div>
      )}
      {me.failed && !me.shown && (
        <p role="alert" className="text-center text-sm text-stone-700">
          {me.failed.error}
          {me.failed.needsPhoto && (
            <>
              {" "}
              <AddPhoto />
            </>
          )}
        </p>
      )}
    </div>
  );
}

/** Collapsed by default: the strip stays the quick view, the picture opens on demand. */
export function OutfitPicture({ items, className }: { items: StripItem[]; className?: string }) {
  return (
    <details className={cx("group", className)}>
      <summary className="tap flex cursor-pointer list-none items-center gap-1.5 text-sm font-semibold text-stone-700 hover:text-stone-900 [&::-webkit-details-marker]:hidden">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0 transition-transform duration-200 ease-soft group-open:rotate-90">
          <path d="m9 6 6 6-6 6" />
        </svg>
        See it as one picture
      </summary>
      <OutfitMockup items={items} className="pt-3" />
      {/* A swapped piece is a different picture. */}
      <TryOn key={pictureKey(items)} items={items} />
    </details>
  );
}
