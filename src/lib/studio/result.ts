import { z } from "zod";
import type { Angle, Wrong } from "./angles";

// The check on each made picture, and what the page shows while a set is being made. Pure; the tests import it directly.

const ISSUES = {
  none: null,
  wrong_angle: { say: "It may be turned the wrong way.", wrong: "pose" },
  cropped: { say: "Part of the body may be cut off.", wrong: "pose" },
  body_error: { say: "An arm, leg, hand or foot may look wrong.", wrong: "pose" },
  extra_person: { say: "Someone else may be in it.", wrong: null },
  clothes: { say: "The clothes may not match the other pictures.", wrong: null },
  hair: { say: "The hair or beard may not match.", wrong: "hair" },
  worn: { say: "Something on the head or ears may not match.", wrong: null },
} as const satisfies Record<string, { say: string; wrong: Wrong | null } | null>;

export const Verdict = z.object({
  issue: z
    .enum(Object.keys(ISSUES) as [keyof typeof ISSUES, ...Array<keyof typeof ISSUES>])
    .describe(
      "the most serious clear problem with image 1, else none. wrong_angle: clearly not the requested view. cropped: head or shoes outside the frame. body_error: extra or badly misshapen limbs, hands or feet, or one missing that image 2 shows; an arm hidden behind the body in a side view is normal. extra_person: more than one person. clothes: not a plain grey t-shirt, dark trousers and white sneakers. hair: hair length, hairstyle or facial hair clearly different from image 2, as far as this view shows it. worn: look closely at the face, head and both ears, including behind them; image 1 shows any object there that image 2 does not, however small, such as glasses, part of a frame, an earpiece or a hearing aid, or it lacks one that image 2 shows and this view would show too. When unsure, none"
    ),
});
export const finding = (v: z.infer<typeof Verdict>) => ISSUES[v.issue];

const EXPECT: Record<Angle, string> = {
  "000": "facing the camera straight on",
  "045": "in a three-quarter front view, turned toward the RIGHT EDGE of the picture",
  "090": "in a side profile, nose pointing at the RIGHT EDGE of the picture",
  "135": "in a three-quarter back view, turned away and toward the RIGHT EDGE of the picture",
  "180": "from directly behind",
  "225": "in a three-quarter back view, turned away and toward the LEFT EDGE of the picture",
  "270": "in a side profile, nose pointing at the LEFT EDGE of the picture",
  "315": "in a three-quarter front view, turned toward the LEFT EDGE of the picture",
};
export const checkText = (angle: Angle) =>
  `Image 1 is a computer-made full-body picture that should show one person ${EXPECT[angle]}. Image 2 is a reference for hair, limbs and anything worn on the head only; ignore its pose, clothes and background. Is anything clearly wrong with image 1?`;

export type ShotRow = {
  id: string;
  angle: Angle;
  attempt: number;
  status: "sending" | "queued" | "saving" | "checking" | "ready" | "failed";
  image_path: string | null;
  problem: string | null;
  auto: boolean;
};
export const settled = (s: Pick<ShotRow, "status">) => s.status === "ready" || s.status === "failed";

export const REDOS_PER_SET = 10;
/** The 2 fronts, and later the 7 turned pictures, are part of the set. Failed and automatic ones cost the person nothing. */
export function redosLeft(shots: ShotRow[], turned: boolean): number {
  const used = shots.filter((s) => s.status !== "failed" && !s.auto).length - 2 - (turned ? 7 : 0);
  return Math.max(0, REDOS_PER_SET - Math.max(0, used));
}

/** One spot on the page: its newest finished picture, and whether another is on its way or the last try didn't work. */
export type Tile = { angle: Angle; id: string | null; path: string | null; problem: string | null; making: boolean; failed: boolean };
export type Progress = { working: boolean; redosLeft: number; fronts: Tile[]; angles: Tile[] };

export function progress(status: string, frontPath: string | null, shots: ShotRow[], angles: Angle[]): Progress {
  const turned = status === "angles" || status === "review";
  const byAttempt = [...shots].sort((a, b) => a.attempt - b.attempt);
  const tile = (angle: Angle, done: ShotRow | undefined, making: boolean, failed: boolean): Tile => ({
    angle,
    id: done?.id ?? null,
    path: done?.image_path ?? null,
    problem: done?.problem ?? null,
    making,
    failed,
  });
  const fronts = byAttempt.filter((s) => s.angle === "000").map((s) => tile("000", s.status === "ready" ? s : undefined, !settled(s), s.status === "failed"));
  return {
    // "angles" always moves on by itself, and so does "front" until there is something to choose from.
    working: !shots.every(settled) || status === "angles" || (status === "front" && !fronts.some((f) => f.path)),
    redosLeft: redosLeft(shots, turned),
    fronts,
    angles: !turned
      ? []
      : angles.map((a) => {
          if (a === "000") return { ...tile(a, undefined, false, false), path: frontPath };
          const mine = byAttempt.filter((s) => s.angle === a);
          const last = mine.at(-1);
          const making = last ? !settled(last) : status === "angles";
          return tile(a, mine.findLast((s) => s.status === "ready"), making, !making && last?.status !== "ready");
        }),
  };
}
