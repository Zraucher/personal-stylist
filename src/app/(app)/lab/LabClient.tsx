"use client";

import { useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button, ButtonLink, Card, ChipButton, ChipGroup, EmptyState, Eyebrow, Notice, Thumb } from "@/components/ui";
import { RATINGS, reasonOptions, type PieceSlot, type RowSlot, type TasteRating } from "@/lib/taste/reasons";
import { OCCASIONS, outfitName, type ClosetPiece, type Occasion } from "@/lib/today/candidates";
import { comboKey, groupSlots, kindOf, type SlotGroup } from "@/lib/taste/lab";
import type { Composition } from "@/lib/outfit/composition";
import { checkOutfitAction, saveOutfit } from "../outfits/actions";
import { OverallChip, cleanHeadline } from "../outfits/CompositionPanel";
import { saveLabRating } from "./actions";
import Choices from "./Choices";
import PieceEditor, { type Picker } from "./PieceEditor";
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
  const closePicker = () => {
    setPicker(null);
    editorRef.current?.focus();
  };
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
          <PieceEditor
            items={all}
            itemIds={itemIds}
            closet={closet}
            byId={byId}
            ask={{ occasion: o.occasion, weather: o.weather }}
            picker={picker}
            onPicker={setPicker}
            groupRef={editorRef}
            onClose={closePicker}
            onEdit={edit}
            onStatus={setStatus}
            locked={locked}
          />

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
