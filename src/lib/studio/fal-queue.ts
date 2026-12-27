// fal's queue for the photo studio. These are photos of people, so fal is told not to store the request,
// and the picture comes back inside the reply instead of as a public link.
import type { Step } from "./angles";

const QUEUE = "https://queue.fal.run/";
/** Seedream keeps the build; GPT Image gets the face right. Prices are rounded up from fal's list, so they never count low. */
export const STEPS: Record<Step, { model: string; usd: number }> = {
  body: { model: "bytedance/seedream/v5.5/edit", usd: 0.07 },
  angle: { model: "bytedance/seedream/v5.5/edit", usd: 0.07 },
  face: { model: "openai/gpt-image-2.6/sunburst/edit", usd: 0.12 },
};

/** Orders one picture. Returns the job's address, or null when fal didn't take it. */
export async function submit(key: string, step: Step, prompt: string, image_urls: string[]): Promise<string | null> {
  const res = await fetch(QUEUE + STEPS[step].model, {
    method: "POST",
    headers: { Authorization: `Key ${key}`, "Content-Type": "application/json", "X-Fal-Store-IO": "0", "X-Fal-No-Retry": "1" },
    body: JSON.stringify({ prompt, image_urls, sync_mode: true, image_size: { width: 1024, height: 1536 }, num_images: 1, output_format: "png" }),
    signal: AbortSignal.timeout(30_000),
  }).catch(() => null);
  const job = (await res?.json().catch(() => null)) as { response_url?: string } | null;
  // The key is sent to this address later, so it must be fal's.
  if (res?.ok && job?.response_url?.startsWith(QUEUE)) return job.response_url;
  console.error("studio submit failed", step, res?.status ?? "no answer", JSON.stringify(job)?.slice(0, 200));
  return null;
}

export type Outcome = { state: "waiting" } | { state: "failed"; charged: boolean } | { state: "done"; image: Blob };

/** Looks at one job once. An unreachable fal reads as "waiting"; the caller gives up by age. */
export async function look(key: string, jobUrl: string): Promise<Outcome> {
  const get = (url: string) => fetch(url, { headers: { Authorization: `Key ${key}` }, signal: AbortSignal.timeout(30_000) }).catch(() => null);
  const s = await get(`${jobUrl}/status`);
  // Replies are only kept for minutes: a missing one was made, and paid for, but not picked up in time.
  if (s?.status === 404) return { state: "failed", charged: true };
  const status = (s?.ok ? await s.json().catch(() => null) : null) as { status?: string } | null;
  if (status?.status !== "COMPLETED") return { state: "waiting" };

  const res = await get(jobUrl);
  const text = await res?.text().catch(() => null);
  if (!res || text == null) return { state: "waiting" };
  let url: unknown;
  try {
    url = JSON.parse(text)?.images?.[0]?.url;
  } catch {}
  const data = typeof url === "string" ? /^data:(image\/(?:png|jpeg|webp));base64,/.exec(url) : null;
  if (res.ok && data) return { state: "done", image: new Blob([Buffer.from((url as string).slice(data[0].length), "base64")], { type: data[1] }) };
  console.error("studio picture failed", res.status, text.slice(0, 200));
  // fal doesn't charge for its own errors; a refused picture may be charged, so count it.
  return { state: "failed", charged: res.status < 500 };
}
