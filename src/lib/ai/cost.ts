// What one Claude call cost, from its usage. Pure; the tests import it directly.

/** US dollars per million tokens (input, output), Anthropic list prices. */
const PRICES: Record<string, [number, number]> = {
  "claude-opus-5-5": [4, 20],
  "claude-sonnet-5-5": [2, 10],
  "claude-haiku-5-5": [0.1, 0.5],
};

export type Usage = {
  input_tokens: number;
  output_tokens: number;
  cache_creation_input_tokens?: number | null;
  cache_read_input_tokens?: number | null;
};

/** Dollars for one call. An unknown model is priced as Opus, so it never counts low. */
export function callCost(model: string, u: Usage): number {
  const [inp, out] = PRICES[model] ?? PRICES["claude-opus-5-5"];
  const input = u.input_tokens + (u.cache_creation_input_tokens ?? 0) * 1.25 + (u.cache_read_input_tokens ?? 0) * 0.1;
  return (input * inp + u.output_tokens * out) / 1_000_000;
}

/** One try-on picture: fal's price (Nano Banana 2 at 1K). Higgsfield lists less, so this never counts low. */
export const TRYON_USD = 0.08;

/** One background removal (BiRefNet v2 on fal, billed by compute second: a fraction of a cent; rounded up). */
export const CUTOUT_USD = 0.005;

export const AI_DAILY_USD = 20;
/** The cap resets at midnight UTC; say it as hours from now, which is right in every timezone. */
export function limitMessage(now = new Date()): string {
  const h = Math.ceil((Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1) - now.getTime()) / 3_600_000);
  return `You've used today's AI allowance. It resets in ${h <= 1 ? "under an hour" : `about ${h} hours`}.`;
}
