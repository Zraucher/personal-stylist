// Try-on pictures from Higgsfield's pay-as-you-go API (console.higgsfield.ai), on Valette's own account and key.
const API = "https://api.higgsfield.ai";
const MODEL = "xai/grok-imagine-image-2.0";
const POLL_MS = 2500;

export type Made = { url: string | null; /** Finished, or still running when we stopped waiting: count it as spent. */ charged: boolean; detail: string };

/** Sends one edit and waits for it. Failed and blocked pictures aren't charged. `key` is "id:secret". */
export async function higgsfieldEdit(key: string, prompt: string, imageUrls: string[], waitMs = 75_000, pollMs = POLL_MS): Promise<Made> {
  const headers = { Authorization: `Key ${key}`, "Content-Type": "application/json" };
  const sent = await fetch(`${API}/${MODEL}`, {
    method: "POST",
    headers,
    body: JSON.stringify({ prompt, image_urls: imageUrls, resolution: "1k", aspect_ratio: "auto", quality: "medium" }),
    signal: AbortSignal.timeout(20_000),
  }).catch(() => null);
  const job = (await sent?.json().catch(() => null)) as { request_id?: string; detail?: unknown } | null;
  if (!sent?.ok || !job?.request_id) return { url: null, charged: false, detail: `submit ${sent?.status ?? "no answer"} ${JSON.stringify(job?.detail ?? null).slice(0, 200)}` };

  const end = Date.now() + waitMs;
  while (Date.now() < end) {
    await new Promise((r) => setTimeout(r, pollMs));
    const res = await fetch(`${API}/requests/${encodeURIComponent(job.request_id)}/status`, { headers, signal: AbortSignal.timeout(10_000) }).catch(() => null);
    const now = (res?.ok ? await res.json().catch(() => null) : null) as { status?: string; images?: Array<{ url?: string }> } | null;
    if (now?.status === "completed") return { url: now.images?.[0]?.url ?? null, charged: true, detail: "completed" };
    if (now?.status && ["failed", "nsfw", "canceled"].includes(now.status)) return { url: null, charged: false, detail: `${now.status} ${job.request_id}` };
  }
  return { url: null, charged: true, detail: `timed out ${job.request_id}` };
}
