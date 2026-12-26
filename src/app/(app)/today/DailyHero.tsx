"use client";

import { useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button, ButtonLink, Card, CheckTick, Chip, EmptyState, Eyebrow, OutfitMockup, type OnMe, type StripItem } from "@/components/ui";
import { groupSlots } from "@/lib/taste/lab";
import type { LabChoiceInput } from "../lab/actions";
import PieceEditor, { type Picker } from "../lab/PieceEditor";
import { pieceName, type LabPiece } from "../lab/piece";
import { editDailyOutfit, loadEditorCloset, wearDailyOutfit } from "./actions";

/** What the chooser ranks pieces for: today's occasion and weather. */
export type DayAsk = Pick<LabChoiceInput, "occasion" | "weather">;

/**
 * Outfit of the day: the one look we pick each morning from the person's own closet.
 * `planned`: it's already today's plan. `locked`: today's plan is worn, so it can't be replaced.
 */
export default function DailyHero({ today, name, reason, items, me, ask, planned, locked, active }: { today: string; name: string; reason: string; items: StripItem[]; me: OnMe | null; ask: DayAsk; planned: boolean; locked: boolean; active: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [done, setDone] = useState(planned);
  const [wore, setWore] = useState(planned && locked);
  const [error, setError] = useState<string | null>(null);
  const wear = () =>
    start(async () => {
      setError(null);
      const r = await wearDailyOutfit().catch(() => ({ ok: false as const, error: "Couldn't save that. Try again." }));
      if (!r.ok) return setError(r.error);
      setDone(true);
      router.refresh();
    });
  // Once it's today's plan, this card stands in for the planned card, so it carries Wore it too.
  const woreIt = () =>
    start(async () => {
      setError(null);
      const r = await fetch("/api/plan", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "wore", date: today }) }).catch(() => null);
      if (!r?.ok) return setError("Couldn't save that. Try again.");
      setWore(true);
      router.refresh();
    });
  // Editing works on a draft; nothing changes until it's saved.
  const [closet, setCloset] = useState<LabPiece[]>([]);
  const [draft, setDraft] = useState<string[] | null>(null);
  const [picker, setPicker] = useState<Picker | null>(null);
  const [status, setStatus] = useState("");
  const [opening, startOpening] = useTransition();
  const group = useRef<HTMLDivElement>(null);
  const byId = useMemo(() => new Map(closet.map((p) => [p.id, p])), [closet]);
  const pieces = groupSlots((draft ?? []).flatMap((id) => byId.get(id) ?? [])).flatMap((g) => g.pieces);
  const openEditor = () =>
    startOpening(async () => {
      setError(null);
      const all = await loadEditorCloset().catch(() => null);
      if (!all) return setError("Couldn't load your closet. Check your connection and try again.");
      setCloset(all);
      setDraft(items.map((i) => i.id).filter((id) => all.some((p) => p.id === id)));
    });
  const closeEditor = () => {
    setDraft(null);
    setPicker(null);
    setStatus("");
    setError(null);
  };
  const saveEdit = (ids: string[]) =>
    start(async () => {
      setError(null);
      const failed = () => ({ ok: false as const, error: "Couldn't save that. Try again." });
      const r = await editDailyOutfit({ date: today, itemIds: ids }).catch(failed);
      if (!r.ok) return setError(r.error);
      // Already today's plan: the plan follows the edit.
      const w = done ? await wearDailyOutfit().catch(failed) : null;
      start(() => {
        closeEditor();
        if (w && !w.ok) {
          setDone(false);
          setError("Your changes are saved, but today's plan still has the old outfit. Tap Wear this to update it.");
        }
        router.refresh();
      });
    });
  const rate = `/lab?items=${items.map((i) => i.id).join(",")}&source=daily`;

  return (
    <Card as="section" variant={active ? "active" : "surface"} aria-labelledby="daily-title" className="space-y-3">
      <Eyebrow>Today&apos;s suggested outfit</Eyebrow>
      <div className="space-y-1">
        <h2 id="daily-title" className="font-display text-[22px] font-extrabold leading-tight tracking-[-0.02em]">
          {name}
        </h2>
        <p className="text-sm text-stone-600">{reason}</p>
      </div>
      {draft ? (
        <>
          {pieces.length > 0 && <OutfitMockup key="draft" items={pieces.map((p) => ({ ...p, name: pieceName(p) }))} initialMode="ghost" />}
          <p role="status" className="sr-only">
            {status}
          </p>
          <PieceEditor
            items={pieces}
            itemIds={draft}
            closet={closet}
            byId={byId}
            ask={ask}
            picker={picker}
            onPicker={setPicker}
            groupRef={group}
            onClose={() => {
              setPicker(null);
              group.current?.focus();
            }}
            onEdit={setDraft}
            onStatus={setStatus}
            locked={pending}
          />
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" variant="primary" disabled={pending || pieces.length < 2 || draft.join() === items.map((i) => i.id).join()} aria-busy={pending} onClick={() => saveEdit(draft)}>
              {pending ? "Saving…" : "Save changes"}
            </Button>
            <Button type="button" variant="quiet" disabled={pending} onClick={closeEditor}>
              Cancel
            </Button>
            {pieces.length < 2 && <p className="text-sm text-stone-600">Pick at least two pieces.</p>}
          </div>
        </>
      ) : (
        // Opens on the person wearing it; the ghost model stands in until they ask for that picture.
        <OutfitMockup key={items.map((i) => i.id).join()} items={items} me={me} initialMode="ghost" />
      )}
      <div role="status" aria-live="polite" className={draft ? "hidden" : "flex flex-wrap items-center gap-2"}>
        {wore ? (
          <Chip tone="works">
            <CheckTick size={14} animate={!locked} className="-ml-1 text-emerald-700" />
            wore it
          </Chip>
        ) : done ? (
          <>
            <Chip tone="works">
              <CheckTick size={14} animate={!planned} className="-ml-1 text-emerald-700" />
              planned for today
            </Chip>
            <Button type="button" variant="secondary" size="sm" disabled={pending} aria-busy={pending} onClick={woreIt}>
              {pending ? "Saving…" : "Wore it"}
            </Button>
          </>
        ) : (
          !locked && (
            <Button type="button" variant="primary" disabled={pending} aria-busy={pending} onClick={wear}>
              {pending ? "Planning…" : "Wear this"}
            </Button>
          )
        )}
        {!wore && (
          <Button type="button" variant="secondary" disabled={pending || opening} aria-busy={opening} onClick={openEditor}>
            {opening ? "Opening…" : "Edit outfit"}
          </Button>
        )}
        <ButtonLink href={rate} variant="quiet">
          Rate this outfit
        </ButtonLink>
      </div>
      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}
    </Card>
  );
}

/** No pick possible yet: send people to add the pieces an outfit needs. */
export function DailyHeroEmpty({ closetSize }: { closetSize: number }) {
  return (
    <EmptyState
      title={closetSize ? "almost ready for a daily pick" : "your daily outfit starts here"}
      body={closetSize ? "We need a top, a bottom and shoes that suit today to pick your outfit each morning. Add a few more pieces." : "Add your clothes and we'll pick one outfit from them every morning, matched to your day and the weather."}
      action={
        <>
          <ButtonLink href="/closet/basics" variant="secondary" size="sm">
            Tick your basics
          </ButtonLink>
          <ButtonLink href="/closet/new" variant="quiet" size="sm">
            Add a piece
          </ButtonLink>
        </>
      }
    />
  );
}
