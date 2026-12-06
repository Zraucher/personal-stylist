import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { AI_DAILY_USD } from "./cost";

// The person's paid AI and scraping spend today (UTC). In a request it is read through their own session
// cookie, so no caller has to pass a user; a cron wraps each person's work in asUser() instead.
// Both helpers fail open: a ledger hiccup must not break the app.

const today = () => new Date().toISOString().slice(0, 10);
const acting = new AsyncLocalStorage<string>();
// shortcut: a flat, deliberately high guess per Firecrawl call (a scrape is 1 credit, a search a few);
// set it from the plan's real per-credit price if Firecrawl becomes a noticeable share of the cap.
const FIRECRAWL_USD = 0.01;

/** Run a server job's work for one person, so what it spends is counted (and capped) against them. */
export function asUser<T>(userId: string, fn: () => Promise<T>): Promise<T> {
  return acting.run(userId, fn);
}

/** True when today's spend has reached the daily cap. */
export async function overDailyLimit(): Promise<boolean> {
  try {
    const userId = acting.getStore();
    const q = userId
      ? createAdminClient().from("ai_spend").select("usd").eq("user_id", userId)
      : (await createClient()).from("ai_spend").select("usd");
    const { data } = await q.eq("day", today()).maybeSingle();
    return Number(data?.usd ?? 0) >= AI_DAILY_USD;
  } catch (e) {
    console.error("ai spend read failed", e);
    return false;
  }
}

/** Add a call's cost to today's spend. */
export async function recordSpend(usd: number): Promise<void> {
  if (!(usd > 0)) return;
  const amount = Math.min(usd, 5);
  try {
    const userId = acting.getStore();
    const { error } = userId
      ? await createAdminClient().rpc("add_ai_spend_for", { p_user: userId, amount })
      : await (await createClient()).rpc("add_ai_spend", { amount });
    if (error) console.error("ai spend write failed", error.message);
  } catch (e) {
    console.error("ai spend write failed", e);
  }
}

/** Firecrawl, priced per call: skipped once the person is over the cap, counted when it returns. */
export async function paidFetch(run: () => Promise<Response>): Promise<Response | null> {
  if (await overDailyLimit()) return null;
  const r = await run();
  if (r.ok) await recordSpend(FIRECRAWL_USD);
  return r;
}
