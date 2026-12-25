"use client";

import { useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button, ButtonLink, Card, ChipButton, ChipGroup, EmptyState, Eyebrow, Notice, Thumb, cx } from "@/components/ui";
import { RATINGS, reasonOptions, type PieceSlot, type RowSlot, type TasteRating } from "@/lib/taste/reasons";
import { OCCASIONS, outfitName, type ClosetPiece, type Occasion } from "@/lib/today/candidates";
import { comboKey, groupSlots, isKind, kindOf, slotOf, type SlotGroup } from "@/lib/taste/lab";
import type { Composition } from "@/lib/outfit/composition";
import { checkOutfitAction, saveOutfit } from "../outfits/actions";
import { OverallChip, cleanHeadline } from "../outfits/CompositionPanel";
import { saveLabRating } from "./actions";
import Choices from "./Choices";
import { pieceName, type LabPiece } from "./piece";

export type LabOutfit = {
  itemIds: string[];
  occasion: Occasion | null;
  source: "lab" | "daily";
  weather: { feelsMin: number; feelsMax: number; season: "spring" | "summer" | "fall" | "winter"; label: string } | null;
  context: string;
  check: Composition;
};

type RowState = { rating?: TasteRating; reasons: string[]; swap?: string | "none" };
type Gap = { label: string; href: string };

/** The open chooser: what the spot is next to, and what is in it now (null while adding). */
type Picker = { rest: string[]; kind: string; now: string | null };

const MAX_PIECES = 10; // saveOutfit keeps the first ten
const KINDS = [
  { kind: "top", label: "Top", choose: "Choose a top" },
  { kind: "bottom", label: "Bottom", choose: "Choose a bottom" },
  { kind: "dress", label: "Dress", choose: "Choose a dress" },
  { kind: "layer", label: "Layer", choose: "Choose a layer" },
  { kind: "shoe", label: "Shoes", choose: "Choose shoes" },
  { kind: "other", label: "Accessory", choose: "Choose an accessory" },
];
const chooseLabel = (kind: string) => (KINDS.find((k) => k.kind === kind) ?? KINDS[5]).choose;

export default function LabClient({ outfits: fresh, closet }: { outfits: LabOutfit[]; closet: LabPiece[] }) {
  const router = useRouter();
  // Saving an outfit refreshes the page's data, so the stack is held here and only replaced when they ask for more.
  const [outfits, setOutfits] = useState(fresh);
  const [waitingOn, setWaitingOn] = useState<LabOutfit[] | null>(null);
  const [edited, setEdited] = useState<string[] | null>(null);
  const [check, setCheck] = useState<Composition | "checking" | null>(null);
  const [picker, setPicker] = useState<Picker | null>(null);
  const [kept, setKept] = useState(false);
  const [keeping, startKeeping] = useTransition();
  const checkRun = useRef(0);
  const editorRef = useRef<HTMLDivElement>(null);
  const byId = useMemo(() => new Map(closet.map((p) => [p.id, p])), [closet]);
  const [index, setIndex] = useState(0);
  const [rows, setRows] = useState<Record<string, RowState>>({});
  const [gaps, setGaps] = useState<Gap[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  const [rated, setRated] = useState(0);
  const [pending, start] = useTransition();

  /** Back to the suggestion as we made it. */
  const reset = () => {
    checkRun.current++;
    setEdited(null);
    setCheck(null);
    setPicker(null);
    setKept(false);
    setRows({});
  };

  const next = (msg: string) => {
    reset();
    setGaps(null);
    setError(null);
    setStatus(msg);
    setIndex((i) => i + 1);
  };

  if (waitingOn && fresh !== waitingOn) {
    setWaitingOn(null);
    setOutfits(fresh);
    setIndex(0);
    setRated(0);
  }

  if (index >= outfits.length) {
    return (
      <div className="space-y-3">
        <p role="status" className="sr-only">
          {status}
        </p>
        <EmptyState
          title="that's the stack"
          body={rated ? `You rated ${rated} ${rated === 1 ? "outfit" : "outfits"}. We'll use them for your next picks.` : "Want a fresh set? We'll put together new combinations."}
          action={
            <Button type="button" variant="secondary" disabled={!!waitingOn} aria-busy={!!waitingOn || undefined} onClick={() => {
                // Starts over when the new outfits arrive; resetting early would let a fast tap re-rate one already saved.
                setWaitingOn(fresh);
                setStatus("");
                router.refresh();
              }}>
              {waitingOn ? "Making outfits…" : "Make more outfits"}
            </Button>
          }
        />
      </div>
    );
  }

  const o = outfits[index];
  const itemIds = edited ?? o.itemIds;
  const groups = groupSlots(itemIds.flatMap((id) => byId.get(id) ?? []));
  const present = groups.map((r) => r.slot);
  const all = groups.flatMap((r) => r.pieces);
  const shownCheck = edited ? check : o.check;
  const locked = pending || !!gaps;
  const askFor = (rest: string[], kind: string) => ({ rest, kind, occasion: o.occasion, weather: o.weather });
  const state = (k: string): RowState => rows[k] ?? { reasons: [] };
  const patch = (k: string, s: Partial<RowState>) => setRows((cur) => ({ ...cur, [k]: { ...state(k), ...s } }));

  /** Change the outfit. Ratings for the changed row and the whole outfit were about something else, so they clear. */
  const edit = (ids: string[], slot: PieceSlot | null) => {
    const run = ++checkRun.current;
    setEdited(ids);
    setKept(false);
    setError(null);
    setRows((cur) => (slot ? Object.fromEntries(Object.entries(cur).filter(([k]) => k !== slot && k !== "outfit")) : {}));
    setCheck(ids.length ? "checking" : null);
    if (!ids.length) return;
    checkOutfitAction(ids)
      .then((r) => r.composition ?? null)
      .catch(() => null)
      .then((c) => {
        if (run === checkRun.current) setCheck(c);
      });
  };
  const pick = (p: LabPiece) => {
    if (!picker || p.id === picker.now) return;
    edit(picker.now ? itemIds.map((id) => (id === picker.now ? p.id : id)) : [...itemIds, p.id], slotOf(p));
    setPicker({ ...picker, now: p.id });
    setStatus(`${pieceName(p)} is in the outfit.`);
  };
  const closePicker = () => {
    setPicker(null);
    editorRef.current?.focus();
  };
  const remove = (p: LabPiece) => {
    edit(itemIds.filter((id) => id !== p.id), slotOf(p));
    setStatus(`${pieceName(p)} is out of the outfit.`);
    closePicker();
  };
  const has = (kind: string) => all.filter((p) => isKind(p, kind)).length;
  const room: Record<string, boolean> = {
    top: !has("top") && !has("dress"),
    bottom: !has("bottom") && !has("dress"),
    dress: !has("top") && !has("bottom") && !has("dress"),
    layer: has("layer") < 2,
    shoe: !has("shoe"),
    other: true,
  };
  const addable = all.length >= MAX_PIECES ? [] : KINDS.filter((k) => room[k.kind] && closet.some((p) => isKind(p, k.kind) && !itemIds.includes(p.id)));

  const keep = () => {
    setError(null);
    startKeeping(async () => {
      const res = await saveOutfit({ itemIds, name: outfitName(all as unknown as ClosetPiece[]), occasion: OCCASIONS.find((x) => x.id === o.occasion)?.label });
      if (res.error) setError(res.error);
      else setKept(true);
    });
  };

  const rate = (k: RowSlot, rating: TasteRating) => {
    const valid = new Set(reasonOptions(rating, k, present).map((r) => r.id));
    patch(k, { rating, reasons: state(k).reasons.filter((r) => valid.has(r)), swap: rating === "love" ? undefined : state(k).swap });
  };
  const toggleReason = (k: string, id: string) => {
    const cur = state(k).reasons;
    patch(k, { reasons: cur.includes(id) ? cur.filter((r) => r !== id) : [...cur, id] });
  };

  const save = () => {
    const overall = state("outfit");
    if (!overall.rating) return;
    const found: Gap[] = [];
    const slots = groups.flatMap((r) => {
      const s = state(r.slot);
      if (!s.rating) return [];
      const off = s.rating !== "love";
      const noMatch = off && s.swap === "none";
      if (noMatch) {
        const target = r.pieces[0];
        const others = all.filter((p) => !r.pieces.includes(p)).map(pieceName);
        const want = target.subcategory ?? r.label.toLowerCase();
        found.push({
          label: want,
          href: `/wishlist?add=${encodeURIComponent(want)}&prefs=${encodeURIComponent(`To wear with ${others.join(", ") || "my outfit"}. ${o.context}.`.slice(0, 400))}`,
        });
      }
      return [
        {
          slot: r.slot,
          itemIds: r.pieces.map((p) => p.id),
          rating: s.rating,
          reasons: s.reasons,
          replacedItemId: off && s.swap && s.swap !== "none" ? r.pieces[0].id : null,
          replacementItemId: off && s.swap && s.swap !== "none" ? s.swap : null,
          noMatch,
        },
      ];
    });
    setError(null);
    start(async () => {
      const res = await saveLabRating({ itemIds, occasion: o.occasion, source: o.source, weather: o.weather, rating: overall.rating!, reasons: overall.reasons, slots });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setRated((n) => n + 1);
      if (found.length) {
        setGaps(found);
        setStatus("Saved. We noted what's missing from your closet.");
      } else next("Saved. Here's the next outfit.");
    });
  };

  const rowsToRate: Array<{ k: RowSlot; label: string; row?: SlotGroup<LabPiece> }> = [{ k: "outfit", label: "Whole outfit" }, ...groups.map((r) => ({ k: r.slot, label: r.label, row: r }))];

  return (
    <div className="space-y-4">
      <p role="status" aria-live="polite" className="text-sm text-stone-600">
        {status}
      </p>
      <Card variant="active" className="space-y-5">
        <div className="space-y-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <Eyebrow>{o.context}</Eyebrow>
            <p className="text-xs tabular-nums text-stone-500">
              Outfit {index + 1} of {outfits.length}
            </p>
          </div>
          <div ref={editorRef} tabIndex={-1} role="group" aria-label="Pieces in this outfit" className="grid grid-cols-4 gap-2 sm:gap-3">
            {all.map((p) => {
              const on = picker?.now === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  aria-expanded={on}
                  disabled={locked}
                  onClick={() => (on ? setPicker(null) : setPicker({ rest: itemIds.filter((id) => id !== p.id), kind: kindOf(p), now: p.id }))}
                  className={cx(
                    "tap flex flex-col gap-1 rounded-thumb p-1 text-left ring-1 ring-inset transition-colors duration-200 ease-soft",
                    on ? "bg-stone-200 ring-stone-900" : "ring-line-strong hover:ring-stone-400"
                  )}
                >
                  <Thumb src={p.url} alt="" item={p} />
                  <span className="line-clamp-2 block text-xs text-stone-700">
                    <span className="sr-only">Swap or remove </span>
                    {pieceName(p)}
                  </span>
                </button>
              );
            })}
          </div>
          <p className="text-sm text-stone-600">{all.length ? "Tap a piece to swap or remove it." : "Add a piece to start your outfit."}</p>

          {picker && !locked && (
            <Card variant="inset" className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-stone-700">{chooseLabel(picker.kind)}</h2>
                <div className="flex gap-1">
                  {picker.now && (
                    <Button type="button" variant="quiet" size="sm" onClick={() => remove(byId.get(picker.now!)!)}>
                      Remove
                    </Button>
                  )}
                  <Button type="button" variant="secondary" size="sm" onClick={closePicker}>
                    Done
                  </Button>
                </div>
              </div>
              <Choices key={comboKey(picker.rest) + picker.kind} ask={askFor(picker.rest, picker.kind)} byId={byId} label={chooseLabel(picker.kind)} selected={picker.now} onPick={pick} />
            </Card>
          )}

          {!locked && addable.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-semibold text-stone-700">Add</span>
              <ChipGroup label="Add a piece">
                {addable.map((k) => (
                  <ChipButton key={k.kind} selected={picker?.kind === k.kind && !picker.now} onClick={() => setPicker({ rest: itemIds, kind: k.kind, now: null })}>
                    {k.label}
                  </ChipButton>
                ))}
              </ChipGroup>
            </div>
          )}

          <div aria-live="polite">
            {shownCheck === "checking" ? (
              <p className="text-sm text-stone-600">Checking the outfit…</p>
            ) : shownCheck ? (
              <div className="flex items-start gap-2">
                <OverallChip overall={shownCheck.overall} />
                <p className="text-sm text-stone-700">{cleanHeadline(shownCheck.headline)}</p>
              </div>
            ) : all.length ? (
              <p className="text-sm text-stone-600">We couldn&apos;t check this one. You can still rate it.</p>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" variant="secondary" size="sm" onClick={keep} disabled={all.length < 2 || keeping || kept} aria-busy={keeping || undefined}>
              {keeping ? "Saving…" : kept ? "✓ Saved" : "Save to my outfits"}
            </Button>
            {edited && !locked && (
              <Button
                type="button"
                variant="quiet"
                size="sm"
                onClick={() => {
                  reset();
                  setStatus("Back to our suggestion.");
                  editorRef.current?.focus();
                }}
              >
                Back to the suggestion
              </Button>
            )}
            {all.length > 0 && !locked && (
              <Button
                type="button"
                variant="quiet"
                size="sm"
                onClick={() => {
                  edit([], null);
                  setStatus("Empty outfit. Add a piece to start.");
                  closePicker();
                }}
              >
                Start empty
              </Button>
            )}
            {kept && <span role="status" className="sr-only">Saved to your outfits</span>}
          </div>
        </div>

        {all.length > 0 && rowsToRate.map(({ k, label, row }) => {
          const s = state(k);
          const reasons = s.rating ? reasonOptions(s.rating, k, present) : [];
          const off = !!row && !!s.rating && s.rating !== "love";
          const target = row?.pieces[0];
          return (
            <section key={k} aria-label={label} className="space-y-2.5 border-t border-line pt-4">
              <div className="flex items-center gap-3">
                {row && (
                  <div className="flex gap-1.5">
                    {row.pieces.map((p) => (
                      <Thumb key={p.id} size="sm" src={p.url} alt="" item={p} />
                    ))}
                  </div>
                )}
                <div className="min-w-0">
                  <h2 className="font-display text-lg font-bold leading-snug">{label}</h2>
                  {row && <p className="truncate text-sm text-stone-600">{row.pieces.map(pieceName).join(" + ")}</p>}
                </div>
              </div>
              <ChipGroup label={`Rate the ${label.toLowerCase()}`}>
                {RATINGS.map((r) => (
                  <ChipButton key={r.id} selected={s.rating === r.id} onClick={() => rate(k, r.id)}>
                    {r.label}
                  </ChipButton>
                ))}
              </ChipGroup>

              {s.rating && (
                <Card variant="inset" className="space-y-3">
                  <p className="text-sm font-semibold text-stone-700">Why? Pick any that fit.</p>
                  <ChipGroup label={`Reasons for the ${label.toLowerCase()}`}>
                    {reasons.map((r) => (
                      <ChipButton key={r.id} selected={s.reasons.includes(r.id)} onClick={() => toggleReason(k, r.id)}>
                        {r.label}
                      </ChipButton>
                    ))}
                  </ChipGroup>

                  {off && row && target && (
                    <div className="space-y-2">
                      <p className="text-sm font-semibold text-stone-700">What would you wear instead of the {pieceName(target)}?</p>
                      <Choices
                        key={comboKey(itemIds)}
                        ask={askFor(itemIds.filter((id) => id !== target.id), kindOf(target))}
                        byId={byId}
                        label={`Swap for the ${pieceName(target)}`}
                        hide={target.id}
                        selected={s.swap ?? null}
                        onPick={(p) => patch(k, { swap: s.swap === p.id ? undefined : p.id })}
                      />
                      <ChipButton selected={s.swap === "none"} onClick={() => patch(k, { swap: s.swap === "none" ? undefined : "none" })}>
                        I don&apos;t have anything that works here
                      </ChipButton>
                    </div>
                  )}
                </Card>
              )}
            </section>
          );
        })}
      </Card>

      {error && <Notice tone="error">{error}</Notice>}

      {gaps ? (
        <div className="space-y-3">
          <Notice tone="success">Saved. Want to find what&apos;s missing? We&apos;ll add it to your wishlist and search stores in your colors.</Notice>
          <div className="flex flex-wrap items-center gap-2">
            {gaps.map((g) => (
              <ButtonLink key={g.href} href={g.href} variant="secondary" size="sm">
                Find {g.label} to buy
              </ButtonLink>
            ))}
            <Button type="button" variant="primary" onClick={() => next("Here's the next outfit.")}>
              Next outfit
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="primary" onClick={save} disabled={!state("outfit").rating || !all.length || pending} aria-busy={pending || undefined}>
            {pending ? "Saving…" : "Save and next"}
          </Button>
          <Button type="button" variant="quiet" onClick={() => next("Skipped. Here's the next outfit.")} disabled={pending}>
            Skip
          </Button>
          {!state("outfit").rating && <p className="text-sm text-stone-500">Rate the whole outfit to save.</p>}
        </div>
      )}
    </div>
  );
}
