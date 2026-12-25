import { z } from "zod";

/** One chip in a profile list. Profiles hold whole phrases, not only single words. */
export const tag = z.string().trim().min(1).max(200);

/** What to tell the user when a profile form fails its checks. */
export function issueText(e: z.ZodError): string {
  const i = e.issues[0];
  if (i?.code !== "too_big" || (i.origin !== "string" && i.origin !== "array")) return i?.message ?? "Check the form and try again.";
  const field = String(i.path[0] ?? "This field").replaceAll("_", " ");
  const name = field[0].toUpperCase() + field.slice(1);
  return i.origin === "string" ? `${name}: keep each entry to ${i.maximum} characters or fewer.` : `${name}: keep it to ${i.maximum} entries or fewer.`;
}
