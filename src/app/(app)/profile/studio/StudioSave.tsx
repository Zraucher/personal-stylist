"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button, Card, Checkbox, ConfirmButton, Notice, SectionTitle, Thumb } from "@/components/ui";
import { PHOTO_GROUPS } from "@/lib/profile/photo-slots";
import { ANGLE_SLOTS, type Angle } from "@/lib/studio/angles";
import { spotChanges, type Tile } from "@/lib/studio/result";
import { saveStudioSet } from "./actions";

const SPOT = Object.fromEntries(PHOTO_GROUPS.flatMap((g) => g.slots.map((s) => [s.id, s.label])));
const list = (names: string[]) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);

type Props = {
  /** The version of each picture on screen. */
  tiles: Tile[];
  names: Record<Angle, string>;
  urls: Record<string, string>;
  /** The photo in each Profile spot now. */
  spots: Record<string, string>;
  disabled: boolean;
};

/** Which pictures go on the Profile. A spot that already has a photo starts unticked, so nothing is replaced without a tap. */
export default function StudioSave({ tiles, names, urls, spots, disabled }: Props) {
  const router = useRouter();
  const [on, setOn] = useState<Angle[]>(() => tiles.filter((t) => t.path && !spots[ANGLE_SLOTS[t.angle]]).map((t) => t.angle));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const ready = tiles.filter((t) => t.path);
  const chosen = ready.filter((t) => on.includes(t.angle));
  const { removed, movesFront } = spotChanges(chosen.map((t) => t.angle), spots);
  const left = tiles.length - chosen.length;

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      const r = await saveStudioSet(chosen.map((t) => t.id!), removed.map((slot) => spots[slot]));
      if (r.ok) return router.push("/profile#photos");
      setError(r.error);
    } catch {
      setError("Couldn't reach Valette. Check your connection and try again.");
    }
    setSaving(false);
  };

  const effect = (angle: Angle) => {
    const slot = ANGLE_SLOTS[angle];
    if (!spots[slot]) return "This spot is empty";
    if (slot === "full_front" && !spots.full_front_2) return "Your current Front moves to Front 2";
    return `Replaces your ${SPOT[slot]} photo`;
  };

  return (
    <Card as="section" className="space-y-4">
      <SectionTitle
        action={
          chosen.length < ready.length && (
            <Button type="button" variant="quiet" size="sm" disabled={disabled || saving} onClick={() => setOn(ready.map((t) => t.angle))}>
              Tick all
            </Button>
          )
        }
      >
        Put them on your Profile
      </SectionTitle>
      <p className="text-[15px] leading-relaxed text-stone-600">Tick the ones you want. We use the Front to show outfits on you.</p>
      {error && <Notice tone="error">{error}</Notice>}
      {saving && <Notice>Saving your pictures…</Notice>}

      <ul className="divide-y divide-line">
        {ready.map((t) => {
          const now = spots[ANGLE_SLOTS[t.angle]];
          return (
            <li key={t.angle} className="flex items-center gap-3 py-2">
              <Checkbox
                className="min-h-14 min-w-0 flex-1"
                checked={on.includes(t.angle)}
                disabled={disabled || saving}
                onChange={(e) => setOn((had) => (e.target.checked ? [...had, t.angle] : had.filter((a) => a !== t.angle)))}
                label={
                  <span className="min-w-0">
                    <span className="block font-medium text-stone-800">{names[t.angle]}</span>
                    <span className="block text-xs leading-relaxed text-stone-600">{effect(t.angle)}</span>
                  </span>
                }
              />
              {now && (
                <>
                  <Thumb size="xs" src={urls[now]} alt={`Your ${SPOT[ANGLE_SLOTS[t.angle]]} photo now`} />
                  <span aria-hidden="true" className="text-stone-500">
                    →
                  </span>
                </>
              )}
              <Thumb size="xs" src={urls[t.path!]} alt={`New picture: ${names[t.angle]}`} />
            </li>
          );
        })}
      </ul>

      <ConfirmButton
        title={chosen.length === 1 ? "Save 1 picture?" : `Save ${chosen.length} pictures?`}
        body={
          <div className="space-y-2">
            {removed.length > 0 && (
              <p>
                This deletes your current {list(removed.map((s) => SPOT[s]))} {removed.length === 1 ? "photo" : "photos"} from your Profile.
              </p>
            )}
            {movesFront && <p>Your current Front moves to Front 2.</p>}
            <p>
              It also closes this set: the photos you added for it{left > 0 && `, ${left === 1 ? "the picture" : `the ${left} pictures`} you left out`} and any earlier tries are deleted. This can&apos;t be undone.
            </p>
          </div>
        }
        confirmLabel="Save"
        cancelLabel="Not yet"
        confirmTone={removed.length ? "danger" : "neutral"}
        variant="primary"
        size="md"
        disabled={disabled || saving || !chosen.length}
        onConfirm={() => void save()}
      >
        {chosen.length ? `Save ${chosen.length} to my Profile` : "Save to my Profile"}
      </ConfirmButton>
    </Card>
  );
}
