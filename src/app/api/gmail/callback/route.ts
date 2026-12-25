import { after, NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { exchangeCode, GMAIL_SCOPE, gmailConfigured, STATE_COOKIE } from "@/lib/gmail/google";
import { scanGmail } from "@/lib/gmail/scan";
import { seal } from "@/lib/gmail/seal";

export const maxDuration = 300;

const why = (e: unknown) => (e instanceof Error ? e.message : "unknown");

/** Google sends the person back here. Save their permission, then do the first scan in the background. */
export async function GET(request: NextRequest) {
  const { origin, searchParams } = new URL(request.url);
  const back = (result: "connected" | "declined" | "error") => {
    const res = NextResponse.redirect(`${origin}/profile?gmail=${result}#gmail`);
    res.cookies.set(STATE_COOKIE, "", { path: "/api/gmail", maxAge: 0 });
    return res;
  };
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.redirect(`${origin}/login`);
  const state = searchParams.get("state");
  if (!gmailConfigured() || !state || request.cookies.get(STATE_COOKIE)?.value !== `${user.id}.${state}`) return back("error");
  if (searchParams.get("error")) return back("declined");
  const code = searchParams.get("code");
  if (!code) return back("error");

  try {
    const t = await exchangeCode(code, origin);
    // Google lets people untick the Gmail box and still continue.
    if (!(t.scope ?? "").split(" ").includes(GMAIL_SCOPE)) return back("declined");
    if (!t.refresh_token) return back("error");
    // A fresh start: a different mailbox may be connected this time, so look back the full 90 days again.
    const { error } = await createAdminClient()
      .from("gmail_links")
      .upsert({ user_id: user.id, token_enc: seal(t.refresh_token, process.env.GOOGLE_CLIENT_SECRET!, user.id), broken: false, last_scan_at: null });
    if (error) throw new Error(error.message);
  } catch (e) {
    console.error("gmail connect failed", why(e));
    return back("error");
  }
  after(() => scanGmail(user.id, Date.now() + 200_000).catch((e) => console.error("first gmail scan failed", why(e))));
  return back("connected");
}
