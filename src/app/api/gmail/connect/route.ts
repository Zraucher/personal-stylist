import { NextResponse, type NextRequest } from "next/server";
import { randomBytes } from "node:crypto";
import { createClient } from "@/lib/supabase/server";
import { consentUrl, gmailConfigured, STATE_COOKIE } from "@/lib/gmail/google";

/** Profile → "Connect Gmail": off to Google's permission screen. */
export async function GET(request: NextRequest) {
  const { origin } = new URL(request.url);
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.redirect(`${origin}/login`);
  if (!gmailConfigured()) return NextResponse.redirect(`${origin}/profile?gmail=error`);
  const state = randomBytes(24).toString("base64url");
  const res = NextResponse.redirect(consentUrl(origin, state));
  // Tied to this person, so an answer from Google can't land on another account.
  res.cookies.set(STATE_COOKIE, `${user.id}.${state}`, { httpOnly: true, secure: origin.startsWith("https:"), sameSite: "lax", path: "/api/gmail", maxAge: 600 });
  return res;
}
