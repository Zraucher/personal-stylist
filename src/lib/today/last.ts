// The Today choices remembered on this device, so tomorrow's pick is one tap. Pure; imports with .ts for the tests.

import { OCCASIONS, type Occasion } from "./candidates.ts";

export type Hour = "morning" | "midday" | "evening";
export const HOURS: Hour[] = ["morning", "midday", "evening"];
export type LastChoice = { occasion: Occasion; hours: Hour[]; indoorCold: boolean };

export const LAST_KEY = "valette.today.last";

/** A stored choice, or null when it is missing, malformed or names an occasion that no longer exists. */
export function parseLast(raw: string | null): LastChoice | null {
  let v: unknown;
  try {
    v = JSON.parse(raw ?? "");
  } catch {
    return null;
  }
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  if (!OCCASIONS.some((x) => x.id === o.occasion) || !Array.isArray(o.hours)) return null;
  // Kept in HOURS order so the summary line reads the same however they were tapped.
  const hours = HOURS.filter((h) => (o.hours as unknown[]).includes(h));
  return { occasion: o.occasion as Occasion, hours, indoorCold: o.indoorCold === true };
}
