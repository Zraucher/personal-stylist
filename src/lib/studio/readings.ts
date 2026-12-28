import { z } from "zod";
import type { Reading } from "./angles";

// The photo check: what Claude reports, and what that means for the person. Pure; the tests import it directly.

export const MIN_PHOTOS = 4;
export const MAX_PHOTOS = 12;

const ISSUES = {
  none: null,
  collage: "This is several pictures in one. Add them one at a time.",
  computer_made: "This looks computer-made. Use a real photo, so your pictures look like the real you.",
  blurry: "Too blurry. Add a sharper one.",
  dark: "Too dark to see you well. Try one in daylight.",
  face_covered: "Your face is covered. Use one without sunglasses, a mask or a hand in front.",
  filter: "This looks filtered or edited. Use a plain photo.",
  body_hidden: "A coat, bag or object hides your shape. Use one in fitted clothes.",
  too_small: "You're too far away. Use a closer photo.",
} as const;

export const Seen = z.object({
  photo: z.number().int().describe("the photo's number, starting at 1"),
  people: z.enum(["none", "one", "several"]).describe("real people clearly in the photo, including anyone partly in frame; ignore tiny figures far in the background"),
  child_or_teen: z.boolean().describe("true if any main person looks like a child or teenager; an adult who merely looks young is false"),
  framing: z.enum(["full", "waist_up", "face"]).describe("full: head to feet, both visible. waist_up: about waist or thighs and up. face: head and shoulders"),
  facing: z.enum(["front", "three_quarter", "side", "back"]).describe("where the body points, relative to the camera"),
  clear: z.number().int().describe("how sharp and well lit the person is, from 1 (poor) to 5 (excellent)"),
  issue: z.enum(Object.keys(ISSUES) as [keyof typeof ISSUES, ...Array<keyof typeof ISSUES>]).describe("the one problem that makes the photo a poor guide to this person's real face or shape, else none. Never face_covered for a photo from behind; ordinary glasses, head coverings worn for faith and beards are not problems. body_hidden only for a full photo. collage: several pictures in one image, even if all show the same person. computer_made: an AI-generated or rendered picture of a person rather than a camera photo; look for skin, hair, fabric and light that are too clean and even. The same outfit, place or plain studio background in several photos is normal and not a sign by itself; when unsure, it is a real photo. If collage or computer_made fits, choose it over any other problem"),
});
export type Seen = z.infer<typeof Seen>;

/** One checked photo. `at` is the file's own time: if the file changes later, the check no longer counts. */
export type Checked = Reading & { at: string; /** Only on a photo called computer-made: what else is wrong with it. */ ifReal?: string | null };

export function toChecked(seen: Seen, path: string, at: string): Checked {
  const people = seen.people === "none" ? "We can't see a person in this one." : seen.people === "several" ? "Someone else is in this photo. Use one with only you." : null;
  // A collage of one person can read as several people, so these two come first.
  const wrongKind = seen.issue === "collage" || seen.issue === "computer_made";
  const problem = wrongKind ? ISSUES[seen.issue] : (people ?? ISSUES[seen.issue]);
  return { path, at, framing: seen.framing, facing: seen.facing, clear: Math.min(5, Math.max(1, seen.clear)), newest: false, problem, ...(seen.issue === "computer_made" && { ifReal: people }) };
}

export const looksComputerMade = (r: Reading) => r.problem === ISSUES.computer_made;

/** The person says it is a real photo. That settles only this problem: someone else in the photo still counts. */
export const asReal = ({ ifReal, ...r }: Checked): Checked => ({ ...r, problem: ifReal ?? null });

export const isFace = (r: Reading) => !r.problem && r.framing !== "full" && (r.facing === "front" || r.facing === "three_quarter");

/** What still has to be added before pictures can be made. Empty means ready. */
export function needs(readings: Reading[]): string[] {
  const good = readings.filter((r) => !r.problem);
  const faces = good.filter(isFace);
  const out: string[] = [];
  if (!good.some((r) => r.framing === "full" && (r.facing === "front" || r.facing === "three_quarter"))) out.push("A head-to-feet photo, facing the camera.");
  if (!faces.length) out.push("A clear photo of your face, from the waist up or closer.");
  if (!out.length && good.length < MIN_PHOTOS) out.push(MIN_PHOTOS - good.length === 1 ? "One more good photo of you." : `${MIN_PHOTOS - good.length} more good photos of you.`);
  if (faces.length > 1 && !faces.some((r) => r.newest)) out.push('Tap "Looks like me now" on the face photo that\'s closest to how you look today.');
  return out;
}

/** Views we'd have to guess. Helpful, not required. */
export function guesses(readings: Reading[]): string[] {
  const has = (f: Reading["facing"]) => readings.some((r) => !r.problem && r.facing === f);
  return [...(has("side") ? [] : ["side"]), ...(has("back") ? [] : ["back"])];
}
