import "server-only";
import { tooFast } from "./parse";

// Google sign-in for reading Gmail. Needs GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET; without them the Gmail card stays hidden.

export const GMAIL_SCOPE = "https://www.googleapis.com/auth/gmail.readonly";
export const STATE_COOKIE = "gmail_state";
export const gmailConfigured = () => !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);

/** Google no longer accepts this person's permission; they have to connect again. */
export class GmailRevoked extends Error {}

const redirectUri = (origin: string) => `${origin}/api/gmail/callback`;

export function consentUrl(origin: string, state: string): string {
  const q = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID!,
    redirect_uri: redirectUri(origin),
    response_type: "code",
    scope: GMAIL_SCOPE,
    access_type: "offline",
    prompt: "consent",
    state,
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${q}`;
}

type Tokens = { access_token: string; refresh_token?: string; scope?: string };

async function token(body: Record<string, string>): Promise<Tokens> {
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    body: new URLSearchParams({ client_id: process.env.GOOGLE_CLIENT_ID!, client_secret: process.env.GOOGLE_CLIENT_SECRET!, ...body }),
    signal: AbortSignal.timeout(15000),
  });
  const j = await r.json().catch(() => ({}));
  if (j.error === "invalid_grant") throw new GmailRevoked("invalid_grant");
  if (!r.ok || !j.access_token) throw new Error(`google token ${r.status}`);
  return j as Tokens;
}

export const exchangeCode = (code: string, origin: string) => token({ grant_type: "authorization_code", code, redirect_uri: redirectUri(origin) });
export const freshAccess = async (refresh: string) => (await token({ grant_type: "refresh_token", refresh_token: refresh })).access_token;

/** Hand the permission back to Google. */
export async function revoke(refresh: string): Promise<void> {
  const r = await fetch("https://oauth2.googleapis.com/revoke", { method: "POST", body: new URLSearchParams({ token: refresh }), signal: AbortSignal.timeout(10000) });
  if (!r.ok) throw new Error(`google revoke ${r.status}`);
}

// Gmail's limit is per person per minute, so together these waits outlast it. Callers leave 65 seconds spare for them.
const WAITS = [10_000, 20_000, 35_000];

export async function gmailGet<T>(access: string, path: string): Promise<T> {
  for (let i = 0; ; i++) {
    const r = await fetch(`https://gmail.googleapis.com/gmail/v1/users/me/${path}`, { headers: { Authorization: `Bearer ${access}` }, signal: AbortSignal.timeout(15000) });
    if (r.ok) return (await r.json()) as T;
    const reason = (await r.json().catch(() => null))?.error?.errors?.[0]?.reason;
    if (i >= WAITS.length || !tooFast(r.status, reason)) throw new Error(`gmail ${r.status} ${reason ?? ""}`.trim());
    await new Promise((done) => setTimeout(done, WAITS[i]));
  }
}
