"use client";

import { useEffect, useState } from "react";
import { Button, Notice, Skeleton, Thumb, cx } from "@/components/ui";
import { labChoices, type LabChoiceInput, type LabChoices } from "./actions";
import { pieceName, type LabPiece } from "./piece";

const FIRST = 12;
const GRID = "grid grid-cols-3 gap-2 sm:grid-cols-6";

/** Everything in the closet that could fill a spot. Key it by `ask`, so a new question starts clean. */
export default function Choices({
  ask,
  byId,
  label,
  selected,
  hide,
  onPick,
}: {
  ask: LabChoiceInput;
  byId: Map<string, LabPiece>;
  label: string;
  selected: string | null;
  hide?: string;
  onPick: (p: LabPiece) => void;
}) {
  const [res, setRes] = useState<LabChoices | { error: string } | null>(null);
  const [more, setMore] = useState(false);
  const question = JSON.stringify(ask);

  useEffect(() => {
    let live = true;
    labChoices(JSON.parse(question))
      .catch(() => ({ error: "Couldn't load your pieces. Check your connection and try again." }))
      .then((r) => live && setRes(r));
    return () => {
      live = false;
    };
  }, [question]);

  if (!res) {
    return (
      <div role="status">
        <span className="sr-only">Loading your pieces</span>
        <div className={GRID}>
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="aspect-[4/5] rounded-thumb" />
          ))}
        </div>
      </div>
    );
  }
  if ("error" in res) return <Notice tone="error">{res.error}</Notice>;

  const pieces = (ids: string[]) => ids.filter((id) => id !== hide).flatMap((id) => byId.get(id) ?? []);
  const suits = pieces(res.suits);
  const others = pieces(res.others);
  const grid = (xs: LabPiece[], name: string) => (
    <div role="group" aria-label={name} className={GRID}>
      {xs.map((p) => {
        const on = selected === p.id;
        return (
          <button
            key={p.id}
            type="button"
            aria-pressed={on}
            onClick={() => onPick(p)}
            className={cx(
              "tap flex flex-col gap-1 rounded-thumb p-1 text-left ring-1 ring-inset transition-colors duration-200 ease-soft",
              on ? "bg-stone-200 ring-stone-900" : "ring-line-strong hover:ring-stone-400"
            )}
          >
            <Thumb src={p.url} alt="" item={p} />
            <span className="line-clamp-2 block text-xs text-stone-700">{pieceName(p)}</span>
          </button>
        );
      })}
    </div>
  );

  if (!suits.length && !others.length) return <p className="text-sm text-stone-600">Nothing else in your closet fits this spot.</p>;
  const all = more || suits.length + others.length <= FIRST;
  const showOthers = others.length > 0 && (all || !suits.length);
  return (
    <div className="space-y-3">
      {suits.length > 0 && grid(all ? suits : suits.slice(0, FIRST), label)}
      {showOthers && (
        <div className="space-y-2">
          <p className="text-sm text-stone-600">Made for other weather or another dress level</p>
          {grid(all ? others : others.slice(0, FIRST), `${label}, for other weather or another dress level`)}
        </div>
      )}
      {!all && (
        <Button type="button" variant="quiet" size="sm" onClick={() => setMore(true)}>
          Show all {suits.length + others.length}
        </Button>
      )}
    </div>
  );
}
