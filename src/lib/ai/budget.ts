import "server-only";
import { createClient } from "@/lib/supabase/server";
import { AI_DAILY_USD } from "./cost";

// The signed-in person's AI spend today (UTC), read through their own session cookie, so no
// caller has to pass a user. With no session (crons) there is no row and nothing is recorded.
// Both helpers fail open: a ledger hiccup must not break the app.

const today = () => new Date().toISOString().slice(0, 10);

/** True when today's spend has reached the daily cap. */
export async function overDailyLimit(): Promise<boolean> {
  try {
    const supabase = await createClient();
    const { data } = await supabase.from("ai_spend").select("usd").eq("day", today()).maybeSingle();
    return Number(data?.usd ?? 0) >= AI_DAILY_USD;
  } catch (e) {
    console.error("ai spend read failed", e);
    return false;
  }
}

/** Add a call's cost to today's spend. */
export async function recordSpend(usd: number): Promise<void> {
  if (!(usd > 0)) return;
  try {
    const supabase = await createClient();
    const { error } = await supabase.rpc("add_ai_spend", { amount: Math.min(usd, 5) });
    if (error) console.error("ai spend write failed", error.message);
  } catch (e) {
    console.error("ai spend write failed", e);
  }
}
