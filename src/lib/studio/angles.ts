// The 8 angles, what we ask the image models for, and which of the person's photos to send. Pure; the tests import it directly.

/** Each angle in degrees, and the Profile spot its picture fills. */
export const ANGLE_SLOTS = {
  "000": "full_front",
  "045": "full_three_quarter",
  "090": "full_side",
  "135": "full_back_three_quarter",
  "180": "full_back",
  "225": "full_back_three_quarter_2",
  "270": "full_side_2",
  "315": "full_three_quarter_2",
} as const;
export type Angle = keyof typeof ANGLE_SLOTS;
export const TURNED = (Object.keys(ANGLE_SLOTS) as Angle[]).filter((a) => a !== "000");
export type Step = "body" | "face" | "angle";

/** What was wrong with the try before, added to the next request. */
const FIX = {
  face: "The last try got the face wrong: match the real face in the photos as closely as you can.",
  hair: "The last try got the hair wrong: match the hairline, hairstyle, hair length and any facial hair exactly.",
  body: "The last try got the body shape wrong: match the real shoulders, arms, chest, waist and legs in the photos, no slimmer, larger or more muscular.",
  skin: "The last try got the skin tone wrong: match the real skin tone in the photos on the face, neck and arms.",
  pose: "The last try had the wrong pose, or part of the body wrong or cut off: follow the direction exactly, with natural hands and feet and the whole body inside the frame.",
} as const;
export type Wrong = keyof typeof FIX;
export const WRONGS = Object.keys(FIX) as [Wrong, ...Wrong[]];

// Directions are written from the picture's edges: image models mix up "their left".
type Edge = "RIGHT" | "LEFT";
const quarter = (e: Edge) =>
  `with feet, hips, shoulders and head all turned a full 45 degrees toward the ${e} EDGE of the picture: a three-quarter front view, chest still visible, nose pointing ${e.toLowerCase()} of the camera`;
const side = (e: Edge) =>
  `in a strict side profile at exactly 90 degrees: feet, hips, shoulders and head all point at the ${e} EDGE of the picture, only one eye and one ear visible, the far arm hidden behind the body`;
const backQuarter = (e: Edge) =>
  `in a three-quarter back view: facing mostly away from the camera and toward the ${e} EDGE of the picture, back clearly visible, only a sliver of the face visible`;
const VIEW: Record<Angle, string> = {
  "000": "facing the camera straight on, arms relaxed slightly away from the body",
  "045": quarter("RIGHT"),
  "090": side("RIGHT"),
  "135": backQuarter("RIGHT"),
  "180": "from directly behind, facing straight away from the camera, no face visible",
  "225": backQuarter("LEFT"),
  "270": side("LEFT"),
  "315": quarter("LEFT"),
};

const LOOK =
  "Plain fitted mid-grey crew-neck t-shirt, slim charcoal trousers, plain white low-top sneakers. No watch, jewelry or belt. Seamless light grey studio background, soft even light, natural skin. Full body from head to shoes inside the frame with a little space above and below, camera at chest height, person centered. Vertical 2:3 photo.";

/** Which of the person's own ears has a hearing aid. It often doesn't show from the front, so we ask. */
export const HEARING = ["none", "left", "right", "both"] as const;
export type Hearing = (typeof HEARING)[number];
/** Where a hearing aid shows in a turned picture, or null when this view hides it. Turned to the picture's right edge, a person shows their right ear. */
export function aidSpot(angle: Angle, hearing: Hearing): string | null {
  if (hearing === "none" || angle === "000") return null;
  if (angle === "180") return hearing === "both" ? "both ears" : `the ear nearer the ${hearing.toUpperCase()} EDGE of the picture`;
  const shown = Number(angle) < 180 ? "right" : "left";
  return hearing === "both" || hearing === shown ? "the ear that faces the camera" : null;
}

// The turned pictures name a worn item only when the person told us about it: naming glasses or a hearing aid made them appear on people without one.
const worn = (step: Step, aid: string | null) =>
  step === "angle"
    ? aid
      ? `Keep everything the person wears in image 1. They also wear a small hearing aid on ${aid}: show it the way it looks in their photos, and add nothing else`
      : "Everything the person wears is visible in image 1: keep that and add nothing else. Apart from that, the head, ears and neck are only natural skin and hair"
    : "Keep any glasses, head covering, hearing aid, prosthetic or mobility aid they wear";
const real = (step: Step, aid: string | null) =>
  `Keep the person's real face, hair, any facial hair, skin tone, body shape, build and proportions exactly as in the photos. ${worn(step, aid)}. Match the arm, chest, waist and leg size in the photos: do not add muscle, slim, enlarge, smooth, retouch or change their age. One person only, no text or logos.`;
const KEEP_BODY =
  "Keep everything below the neck in image 1 exactly as it is: same shoulders, arms, chest, waist, legs, pose, clothes, size in the frame, background and light. Do not add muscle. Natural, even skin tone that matches the arms, not red. One person, no text.";

export function studioPrompt(step: Step, angle: Angle, wrong?: Wrong | null, hearing: Hearing = "none"): string {
  const prompt = basePrompt(step, angle, aidSpot(angle, hearing));
  return wrong ? `${prompt} ${FIX[wrong]}` : prompt;
}

function basePrompt(step: Step, angle: Angle, aid: string | null): string {
  if (step === "body")
    return `Photorealistic studio photo of the person in these photos (all the same person). Image 1 shows their full body and build. Image 2 is the most recent: copy its hairstyle, hair length and any facial hair exactly, and ignore different hair in the older photos. Show them ${VIEW[angle]}. Neutral, relaxed expression. ${LOOK} ${real(step, aid)}`;
  if (step === "face" && angle === "000")
    return `Edit image 1. Change only the head so it is clearly the real person in the other images (all the same person). Image 2 is the most recent: match its hairstyle, hair length and any facial hair. Neutral, relaxed expression, facing the camera. ${KEEP_BODY}`;
  if (step === "face")
    return `Edit image 1. Change only the head so it is clearly the same person as in the other images. Image 2 is the approved front view; the others are real photos. Keep the head turned exactly the way it is in image 1, with the hair and any facial hair from image 2.${aid ? ` Keep the small hearing aid on ${aid}.` : ""} ${KEEP_BODY}`;
  return `Photorealistic studio photo of the same person. Image 1 is the approved front view: keep the same clothes, lighting, background, scale, body and hair. The other images show the same person's real face and build. Now show them ${VIEW[angle]}. Neutral expression, standing naturally. ${LOOK} ${real(step, aid)}`;
}

/** What the photo check says about one dropped photo. `clear` runs from 1 (poor) to 5 (sharp). */
export type Reading = {
  path: string;
  framing: "full" | "waist_up" | "face";
  facing: "front" | "three_quarter" | "side" | "back";
  clear: number;
  newest: boolean;
  problem: string | null;
};
/** `first`: the attempt number of this start's first front. Earlier fronts all failed. */
export type Refs = { photos: string[]; faces: string[]; first?: number; hearing?: Hearing };

/**
 * Up to 5 photos, as tested: the best full body, the newest face, a side, a back, then the sharpest others.
 * `faces` are up to 3 for correcting the head, newest first. Null without a usable full body and face.
 */
export function pickRefs(readings: Reading[]): Refs | null {
  const good = readings.filter((r) => !r.problem).sort((a, b) => b.clear - a.clear);
  const toward = good.filter((r) => r.facing === "front" || r.facing === "three_quarter");
  const bodies = toward.filter((r) => r.framing === "full");
  const body = bodies.find((r) => r.facing === "front") ?? bodies[0];
  const faces = toward.filter((r) => r.framing !== "full").sort((a, b) => Number(b.newest) - Number(a.newest));
  if (!body || !faces.length) return null;
  const order = [body, faces[0], good.find((r) => r.facing === "side"), good.find((r) => r.facing === "back"), ...faces, ...good];
  return { photos: [...new Set(order.flatMap((r) => r?.path ?? []))].slice(0, 5), faces: faces.slice(0, 3).map((r) => r.path) };
}
