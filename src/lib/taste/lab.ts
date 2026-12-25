// Outfit Lab helpers: which row a piece belongs to, and which closet pieces could replace one.
// Pure; imports with .ts so plain Node can run the tests.

import { isBottom, isDress, isLayer, isShoe, isTop, OCCASIONS, wearable, type ClosetPiece, type DayConditions, type Occasion } from "../today/candidates.ts";
import { checkOutfit, isNeutral, type Overall } from "../outfit/composition.ts";
import type { ScoreColorProfile, ScoreStyle } from "../scorecard/rules.ts";
import { tasteScore, type Taste } from "./profile.ts";
import type { PieceSlot } from "./reasons.ts";

/** All the row and kind helpers look at, so the client can use them on its lighter pieces. */
type Kinded = Pick<ClosetPiece, "id" | "category" | "subcategory">;

/** Top (outer layer included), Bottom or Dress, Footwear, Accessories (bags, jewelry, belts, hats, extras). */
export function slotOf(p: Kinded): PieceSlot {
  const k = kindOf(p);
  if (k === "shoe") return "footwear";
  if (k === "bottom" || k === "dress") return "bottom";
  return k === "top" || k === "layer" ? "top" : "accessories";
}

/** Narrower than the slot: a swap keeps the kind, so a layer is replaced by a layer. */
export function kindOf(piece: Kinded): string {
  const p = piece as ClosetPiece;
  if (isShoe(p)) return "shoe";
  if (isDress(p)) return "dress";
  if (isBottom(p)) return "bottom";
  if (isLayer(p)) return "layer";
  if (isTop(p)) return "top";
  return `other:${(p.category ?? "").toLowerCase()}`;
}

/** Kind "other" is any accessory, for adding one. */
export const isKind = (p: Kinded, kind: string) => kindOf(p) === kind || (kind === "other" && kindOf(p).startsWith("other:"));

export type SlotGroup<T> = { slot: PieceSlot; label: string; pieces: T[] };
const ORDER: PieceSlot[] = ["top", "bottom", "footwear", "accessories"];
const LABEL: Record<PieceSlot, string> = { top: "Top", bottom: "Bottom", footwear: "Footwear", accessories: "Accessories" };

/** Rows for an outfit, in order, leaving out rows it has no piece for. Core pieces come before layers. */
export function groupSlots<T extends Kinded>(items: T[]): SlotGroup<T>[] {
  return ORDER.map((slot) => {
    const pieces = items.filter((p) => slotOf(p) === slot).sort((a, b) => Number(isLayer(a)) - Number(isLayer(b)));
    const label = slot === "bottom" && pieces.length && pieces.every((p) => kindOf(p) === "dress") ? "Dress" : LABEL[slot];
    return { slot, label, pieces };
  }).filter((g) => g.pieces.length > 0);
}

/** Order-free key for a set of pieces, to avoid showing a combination twice. */
export const comboKey = (ids: string[]) => [...ids].sort().join(",");

const POINTS: Record<Overall, number> = { strong: 3, workable: 2, rework: 0, incomplete: 0 };

/**
 * Does the piece suit the outfit's weather and dress level? Without weather only the dress level counts.
 * Kinder than building from scratch: a light piece is fine on a mild day, and accessories only follow the season.
 */
export function suitsDay(p: ClosetPiece, rest: ClosetPiece[], weather: DayConditions | null, occasion: Occasion | null): boolean {
  const accessory = slotOf(p) === "accessories";
  const band: [number, number] = accessory ? [1, 5] : OCCASIONS.find((o) => o.id === occasion)?.band ?? [1, 5];
  const day: DayConditions = weather ?? { feelsMin: 70, feelsMax: 70, season: "spring" };
  const piece = { ...p, warmth: weather && !accessory ? p.warmth : null, seasons: weather ? p.seasons : [] };
  return wearable(piece, day, band, isLayer(p) ? "layer" : "core", { layered: rest.some(isLayer) || day.feelsMax >= 62 });
}

/**
 * Every available closet piece of a kind that could join `rest`, best first: ranked by the
 * composition check with the rest and then by taste. Pieces that don't suit the day come
 * separately, so nothing in the closet is out of reach.
 */
export function rankChoices(
  rest: ClosetPiece[],
  kind: string,
  closet: ClosetPiece[],
  palette: ScoreColorProfile,
  style: ScoreStyle,
  opts: { taste?: Taste; weather?: DayConditions | null; occasion?: Occasion | null } = {}
): { suits: ClosetPiece[]; others: ClosetPiece[] } {
  const ranked = closet
    .filter((p) => isKind(p, kind) && !rest.some((o) => o.id === p.id) && (!p.status || p.status === "available") && p.verdict !== "cut")
    .map((p) => {
      const items = [...rest, p];
      const score = POINTS[checkOutfit(items, palette, style).overall] * 10 + (opts.taste ? tasteScore(items, opts.taste) : 0) + (p.affinity ?? 0);
      return { p, score, suits: suitsDay(p, rest, opts.weather ?? null, opts.occasion ?? null) };
    })
    .sort((a, b) => b.score - a.score);
  return { suits: ranked.filter((x) => x.suits).map((x) => x.p), others: ranked.filter((x) => !x.suits).map((x) => x.p) };
}

const standsOut = (p: ClosetPiece) => !!p.colors[0] && !isNeutral(p.colors[0].name, p.colors[0].hex ?? null);

/** How often [a standout color, any other piece] may appear in a stack. Later steps only run when the closet is too small to fill it. */
const REPEAT_CAPS = [[1, 3], [1, 5], [2, 5], [Infinity, Infinity]];

/**
 * Take outfits from each list in turn without leaning on the same pieces. `seen` holds combinations
 * not to repeat; `recent` is outfits already shown lately, which count toward the caps.
 */
export function pickStack<T extends { items: ClosetPiece[] }>(lists: T[][], seen: Set<string>, limit: number, recent: ClosetPiece[][] = []): Array<{ list: number; pick: T }> {
  const used = new Map<string, number>();
  const count = (items: ClosetPiece[]) => items.forEach((p) => used.set(p.id, (used.get(p.id) ?? 0) + 1));
  recent.forEach(count);
  const taken = new Set(seen);
  const out: Array<{ list: number; pick: T }> = [];
  for (const [standout, other] of REPEAT_CAPS) {
    let found = true;
    while (found && out.length < limit) {
      found = false;
      lists.forEach((list, i) => {
        if (out.length >= limit) return;
        const pick = list.find((c) => !taken.has(comboKey(c.items.map((p) => p.id))) && c.items.every((p) => (used.get(p.id) ?? 0) < (standsOut(p) ? standout : other)));
        if (!pick) return;
        found = true;
        taken.add(comboKey(pick.items.map((p) => p.id)));
        count(pick.items);
        out.push({ list: i, pick });
      });
    }
  }
  return out;
}
