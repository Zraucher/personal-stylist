import { NextResponse, type NextRequest } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { gmailConfigured } from "@/lib/gmail/google";
import { scanGmail } from "@/lib/gmail/scan";
import { createAdminClient } from "@/lib/supabase/admin";

export const maxDuration = 300;

const DAY = 86_400_000;

function authorized(req: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const got = Buffer.from(req.headers.get("authorization") ?? "");
  const want = Buffer.from(`Bearer ${secret}`);
  return got.length === want.length && timingSafeEqual(got, want);
}

// Runs daily and scans each connected Gmail once a week, so a failed or cut-short scan is picked up the next day.
export async function GET(req: NextRequest) {
  if (!authorized(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (!gmailConfigured()) return NextResponse.json({ scanned: 0 });
  const started = Date.now();
  const ago = (days: number) => new Date(started - days * DAY).toISOString();
  const { data, error } = await createAdminClient()
    .from("gmail_links")
    .select("user_id")
    .eq("broken", false)
    .or(`last_scan_at.is.null,last_scan_at.lt.${ago(6.5)}`)
    .or(`last_try_at.is.null,last_try_at.lt.${ago(0.8)}`)
    .order("last_try_at", { ascending: true, nullsFirst: true })
    .limit(200);
  if (error) return NextResponse.json({ error: "read_failed" }, { status: 500 });
  let scanned = 0;
  let found = 0;
  let failed = 0;
  const until = started + 240_000;
  for (const r of data) {
    if (Date.now() > until) break;
    try {
      found += await scanGmail(r.user_id as string, until);
      scanned++;
    } catch (e) {
      failed++;
      console.error("gmail scan failed", e instanceof Error ? e.message : "unknown");
    }
  }
  return NextResponse.json({ due: data.length, scanned, found, failed });
}
