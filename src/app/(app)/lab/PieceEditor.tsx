"use client";

import type { Ref } from "react";
import { Button, Card, ChipButton, ChipGroup, Thumb, cx } from "@/components/ui";
import type { PieceSlot } from "@/lib/taste/reasons";
import { comboKey, isKind, kindOf, slotOf } from "@/lib/taste/lab";
import type { LabChoiceInput } from "./actions";
import Choices from "./Choices";
import { pieceName, type LabPiece } from "./piece";

/** The open chooser: what the spot is next to, and what is in it now (null while adding). */
export type Picker = { rest: string[]; kind: string; now: string | null };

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

/** Swap, remove or add pieces from the closet. The parent keeps the outfit, so Today and the Lab each decide what an edit does. */
export default function PieceEditor({
  items,
  itemIds,
  closet,
  byId,
  ask,
  picker,
  onPicker,
  groupRef,
  onClose,
  onEdit,
  onStatus,
  locked,
}: {
  items: LabPiece[];
  itemIds: string[];
  closet: LabPiece[];
  byId: Map<string, LabPiece>;
  ask: Pick<LabChoiceInput, "occasion" | "weather">;
  picker: Picker | null;
  onPicker: (p: Picker | null) => void;
  groupRef: Ref<HTMLDivElement>;
  onClose: () => void;
  onEdit: (ids: string[], slot: PieceSlot) => void;
  onStatus: (msg: string) => void;
  locked: boolean;
}) {
  const pick = (p: LabPiece) => {
    if (!picker || p.id === picker.now) return;
    onEdit(picker.now ? itemIds.map((id) => (id === picker.now ? p.id : id)) : [...itemIds, p.id], slotOf(p));
    onPicker({ ...picker, now: p.id });
    onStatus(`${pieceName(p)} is in the outfit.`);
  };
  const remove = (p: LabPiece) => {
    onEdit(itemIds.filter((id) => id !== p.id), slotOf(p));
    onStatus(`${pieceName(p)} is out of the outfit.`);
    onClose();
  };
  const has = (kind: string) => items.filter((p) => isKind(p, kind)).length;
  const room: Record<string, boolean> = {
    top: !has("top") && !has("dress"),
    bottom: !has("bottom") && !has("dress"),
    dress: !has("top") && !has("bottom") && !has("dress"),
    layer: has("layer") < 2,
    shoe: !has("shoe"),
    other: true,
  };
  const addable = items.length >= MAX_PIECES ? [] : KINDS.filter((k) => room[k.kind] && closet.some((p) => isKind(p, k.kind) && !itemIds.includes(p.id)));

  return (
    <>
      <div ref={groupRef} tabIndex={-1} role="group" aria-label="Pieces in this outfit" className="grid grid-cols-4 gap-2 sm:gap-3">
        {items.map((p) => {
          const on = picker?.now === p.id;
          return (
            <button
              key={p.id}
              type="button"
              aria-expanded={on}
              disabled={locked}
              onClick={() => (on ? onPicker(null) : onPicker({ rest: itemIds.filter((id) => id !== p.id), kind: kindOf(p), now: p.id }))}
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
      <p className="text-sm text-stone-600">{items.length ? "Tap a piece to swap or remove it." : "Add a piece to start your outfit."}</p>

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
              <Button type="button" variant="secondary" size="sm" onClick={onClose}>
                Done
              </Button>
            </div>
          </div>
          <Choices key={comboKey(picker.rest) + picker.kind} ask={{ ...ask, rest: picker.rest, kind: picker.kind }} byId={byId} label={chooseLabel(picker.kind)} selected={picker.now} onPick={pick} />
        </Card>
      )}

      {!locked && addable.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-semibold text-stone-700">Add</span>
          <ChipGroup label="Add a piece">
            {addable.map((k) => (
              <ChipButton key={k.kind} selected={picker?.kind === k.kind && !picker.now} onClick={() => onPicker({ rest: itemIds, kind: k.kind, now: null })}>
                {k.label}
              </ChipButton>
            ))}
          </ChipGroup>
        </div>
      )}
    </>
  );
}
