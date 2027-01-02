// Pure: which pieces of an outfit go into try-on, how the model is told about them, and where the result is cached.
import { createHash } from "node:crypto";
import { slotOf } from "../outfit/mockup.ts";
import { originalOf } from "../closet/cutout.ts";
import { isLayer } from "../today/candidates.ts";

export type TryOnPiece = { id: string; name?: string | null; colors?: unknown; image_path: string | null; category: string | null; subcategory: string | null };
/** `path` null: no photo, so the model works from `text`. */
export type TryOnStep = { path: string | null; slot: string; text?: string };

// The original photo, not our cut-out: the model reads the garment better with its real background and full frame (tested 2026-11-23).
const garment = (path: string) => originalOf(path) ?? path;

// Higgsfield's Grok Image takes 10 images; one is the body photo.
const MAX_PIECES = 9;
/** A side or back picture also sends the finished front one, so it has room for one piece fewer. */
export const MAX_VIEW_PIECES = MAX_PIECES - 1;

/** The other ways to see an outfit once its front picture is made. */
export const VIEWS = ["side", "back"] as const;
export type View = (typeof VIEWS)[number];
/** Only the views the person has a photo for; null until that picture is made. */
export type Views = Partial<Record<View, string | null>>;
const SEEN: Record<View, string> = { side: "from the side", back: "from behind" };
const LABEL: Record<string, string> = { dress: "dress", top: "top", bottom: "bottoms", layer: "layer, worn over the top or dress and under any jacket", outer: "jacket or outer layer, worn over everything else", shoes: "shoes", bag: "bag, carried", extra: "accessory" };

/** "navy chinos": the piece in words, its color first unless the name already says it. */
function describe(p: TryOnPiece): string {
  const name = (p.name || p.subcategory || p.category || "piece").replace(/\s+/g, " ").trim().slice(0, 80);
  const color = Array.isArray(p.colors) ? String((p.colors[0] as { name?: string } | undefined)?.name ?? "").slice(0, 30) : "";
  return color && !name.toLowerCase().includes(color.toLowerCase()) ? `${color} ${name}` : name;
}

/** Every piece goes in one call, by photo or in words when it has none (at least one needs a photo): one per slot, a dress replaces top and bottom, extras (belts, hats, jewelry) all go.
 *  A hoodie or overshirt is a layer when there is something under it, otherwise it is the top. */
export function tryOnSteps(pieces: TryOnPiece[]): TryOnStep[] {
  if (!pieces.some((p) => p.image_path)) return [];
  // Photographed pieces first, so one of those wins when two share a slot.
  const all = [...pieces.filter((p) => p.image_path), ...pieces.filter((p) => !p.image_path)];
  const hasDress = all.some((p) => slotOf(p) === "dress");
  const isMid = (p: TryOnPiece) => isLayer(p) && p.category !== "outerwear";
  let hasBase = hasDress || all.some((p) => slotOf(p) === "top" && !isMid(p));
  const seen = new Set<string>();
  const steps: TryOnStep[] = [];
  for (const p of all) {
    const slot = isMid(p) ? (hasBase ? "layer" : "top") : slotOf(p);
    if (slot === "top") hasBase = true;
    if (hasDress && (slot === "top" || slot === "bottom")) continue;
    if (slot !== "extra" && seen.has(slot)) continue;
    seen.add(slot);
    steps.push(p.image_path ? { path: garment(p.image_path), slot } : { path: null, slot, text: describe(p) });
  }
  // Accessories last, so the cap never drops a main piece.
  return [...steps.filter((s) => s.slot !== "extra"), ...steps.filter((s) => s.slot === "extra")].slice(0, MAX_PIECES);
}

/** The instruction for the image model; image 1 is the person, then the pieces in order, then (for a side or back view) the finished front picture. */
export const tryOnPrompt = (steps: TryOnStep[], view?: View) => {
  let image = 1;
  return [
    "Virtual try-on. Image 1 is the person. Keep their face, hair, skin tone, body shape, pose, background and lighting exactly the same.",
    "Dress them in these pieces, replacing what they wear now:",
    ...steps.map((s) => (s.path ? `Image ${++image}: the ${LABEL[s.slot] ?? "piece"}.` : `No image for the ${LABEL[s.slot] ?? "piece"}: use plain "${s.text}".`)),
    "Match each piece's exact color, pattern, fabric and details. Realistic fit, drape and folds, as if photographed wearing them. Add no other clothing, text or logos.",
    ...(view
      ? [
          `Image 1 is taken ${SEEN[view]}: keep that exact angle and do not turn the person.`,
          `Image ${++image} shows the same person already wearing this outfit from the front. Match its colors, fit, lengths, and how each piece is worn (tucked or loose, open or closed), but not its pose or angle.`,
        ]
      : []),
    ...(view === "back" ? ["Show the back of every piece. Front details such as buttons, zips, ties and chest logos must not appear on the back; where no image shows the back, keep it plain."] : []),
  ].join(" ");
};

/** Same body photo and same pieces: same picture, so a repeat costs nothing. */
export const tryOnPath = (userId: string, bodyPath: string, steps: TryOnStep[]) =>
  `${userId}/tryon/${createHash("sha256").update([bodyPath, ...steps.map((s) => `${s.slot}:${s.path ?? s.text}`)].join("|")).digest("hex").slice(0, 32)}.png`;

export const DAILY_TRYONS = 10;
