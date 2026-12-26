"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import ItemPlaceholder from "@/lib/closet/placeholder";
import { layout, type Box, type MockupMode } from "@/lib/outfit/mockup";
import { Button } from "./Button";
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

/** The picture of the person wearing the outfit: `url` null until it's made. */
export type OnMe = { url: string | null; needsPhoto: boolean };
type Made = { url?: string; error?: string; needsPhoto?: boolean };

const making = new Map<string, Promise<Made>>();
/**
 * Make the picture on our server; one already made comes straight back, free. Leaving the page and returning joins the same call.
 * shortcut: reloading mid-way can pay for a second picture (10 a day at most); a saved "being made" mark is the upgrade.
 */
function makeOnMe(items: StripItem[]): Promise<Made> {
  const ids = items.map((i) => i.id);
  const key = ids.join();
  const running = making.get(key);
  if (running) return running;
  const call = (async (): Promise<Made> => {
    try {
      const res = await fetch("/api/tryon", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ itemIds: ids }) });
      const json = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
      return json.url ? { url: json.url } : { error: json.error ?? "We couldn't make the picture. Try again.", needsPhoto: res.status === 409 };
    } catch {
      return { error: "We couldn't make the picture. Check your connection and try again." };
    } finally {
      making.delete(key);
    }
  })();
  making.set(key, call);
  return call;
}

const AddPhoto = () => (
  <Link href="/profile#photos" className="tap font-semibold underline underline-offset-2">
    Add your photo
  </Link>
);

/**
 * The whole look as one picture: a flat lay on a board, or a ghost model (pieces stacked as if worn).
 * shortcut: store photos on white blend into the canvas; a person's own photos keep their background. Cut-outs need a background-removal step.
 * With `me` it opens on the person wearing it, and makes that picture if there isn't one yet.
 */
export function OutfitMockup({ items, className, initialMode = "flatlay", me }: { items: StripItem[]; className?: string; initialMode?: MockupMode; me?: OnMe | null }) {
  const [view, setView] = useState<MockupMode | "me">(me ? "me" : initialMode);
  const mode = view === "me" ? "ghost" : view;
  const make = !!me && !me.url && !me.needsPhoto;
  const [worn, setWorn] = useState<Made & { busy: boolean }>({ busy: make, url: me?.url ?? undefined });
  const pictured = view === "me" ? worn.url : undefined;
  const failedKey = `on-me-failed:${items.map((i) => i.id).join()}`;
  const show = (r: Made) => {
    // A failed picture can still cost money, so the next visit waits for a tap instead of trying by itself.
    try {
      if (r.error) sessionStorage.setItem(failedKey, "1");
    } catch {}
    setWorn({ busy: false, ...r });
  };
  const started = useRef(false);
  useEffect(() => {
    if (!make || started.current) return;
    started.current = true;
    let failed = false;
    try {
      failed = sessionStorage.getItem(failedKey) === "1";
    } catch {}
    (failed ? Promise.resolve<Made>({ error: "We couldn't make today's picture earlier." }) : makeOnMe(items)).then(show);
    // Once, when the card opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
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
        <img src={pictured} alt={`You wearing ${items.map((i) => i.name).join(", ")}`} className="mx-auto aspect-[4/5] w-full max-w-sm rounded-card bg-inset object-contain ring-1 ring-line" />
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
      {view === "me" && (
        <div aria-live="polite" className="text-center text-sm text-stone-600">
          {worn.busy ? (
            <p>Dressing you in today&apos;s outfit… (up to a minute)</p>
          ) : worn.url ? (
            <p className="text-xs">Made with AI, so fit and color can differ a little.</p>
          ) : me?.needsPhoto || worn.needsPhoto ? (
            <p>
              Want to see it on you? Add a full-body photo. <AddPhoto />
            </p>
          ) : (
            <div className="space-y-2">
              <p role="alert">{worn.error}</p>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => {
                  setWorn({ busy: true });
                  makeOnMe(items).then(show);
                }}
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
  const [state, setState] = useState<Made & { busy: boolean }>({ busy: false });
  const run = async () => {
    setState({ busy: true });
    setState({ busy: false, ...(await makeOnMe(items)) });
  };
  return (
    <div className="space-y-2 pt-3" aria-live="polite">
      {state.url ? (
        // eslint-disable-next-line @next/next/no-img-element -- a signed private URL
        <img src={state.url} alt={`You wearing ${items.map((i) => i.name).join(", ")}`} className="mx-auto aspect-[2/3] w-full max-w-sm rounded-card object-cover ring-1 ring-line" />
      ) : (
        <div className="flex justify-center">
          <Button type="button" size="sm" variant="secondary" disabled={state.busy} aria-busy={state.busy || undefined} onClick={run}>
            {state.busy ? "Dressing you… (up to a minute)" : "See it on me"}
          </Button>
        </div>
      )}
      {state.error && (
        <p role="alert" className="text-center text-sm text-stone-700">
          {state.error}
          {state.needsPhoto && (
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
      <TryOn items={items} />
    </details>
  );
}
