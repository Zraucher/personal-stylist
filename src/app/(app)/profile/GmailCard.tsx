"use client";

import { useState, useTransition } from "react";
import { buttonClass, Card, ConfirmButton, Notice, SectionTitle } from "@/components/ui";
import { disconnectGmail } from "./gmail-actions";

export type GmailState = { status: "off" | "on" | "broken"; lastScan: string | null };

const RESULT: Record<string, { tone: "success" | "warn" | "error"; text: string }> = {
  connected: { tone: "success", text: "Gmail is connected. We're looking through your last 90 days of order emails. New pieces will show up in your Closet in a few minutes." },
  declined: { tone: "warn", text: "Gmail wasn't connected. To use this, allow Valette to read your email on Google's screen." },
  error: { tone: "error", text: "We couldn't connect Gmail. Try again." },
};

/** Profile → "Find new purchases": the opt-in weekly Gmail scan. */
export default function GmailCard({ gmail, result }: { gmail: GmailState; result?: string }) {
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const note = result && Object.hasOwn(RESULT, result) ? RESULT[result] : null;
  // A plain link: this leaves the app for Google, so it must not be prefetched.
  const connect = (label: string) => (
    <a href="/api/gmail/connect" className={buttonClass("secondary")}>
      {label}
    </a>
  );
  return (
    <Card id="gmail" className="scroll-mt-20 space-y-4">
      <SectionTitle>Find new purchases</SectionTitle>
      <p className="text-[15px] text-stone-700">
        Connect Gmail and we&apos;ll check your order emails once a week for new clothes. You choose what goes in your closet. We can&apos;t send, change or delete email, and we don&apos;t keep it.
      </p>
      {note && (note.tone !== "success" || gmail.status === "on") && <Notice tone={note.tone}>{note.text}</Notice>}
      {gmail.status === "broken" && <Notice tone="warn">Google stopped sharing your email with us. Reconnect to keep finding new purchases.</Notice>}
      {gmail.status === "on" && <p className="text-sm text-stone-500">{gmail.lastScan ? `Connected. Last checked ${gmail.lastScan}.` : "Connected. Not checked yet."}</p>}
      <div className="flex flex-wrap items-center gap-2">
        {gmail.status === "off" && connect("Connect Gmail")}
        {gmail.status === "broken" && connect("Reconnect Gmail")}
        {gmail.status !== "off" && (
          <ConfirmButton
            title="Disconnect Gmail?"
            body="We'll stop checking and forget any found pieces you haven't added. Your closet stays as it is."
            confirmLabel="Disconnect"
            size="md"
            disabled={busy}
            onConfirm={() =>
              start(async () => {
                const r = await disconnectGmail().catch(() => null);
                setError(r?.ok ? null : (r?.error ?? "Couldn't disconnect. Try again."));
              })
            }
          >
            {busy ? "Disconnecting…" : "Disconnect"}
          </ConfirmButton>
        )}
      </div>
      {error && <Notice tone="error">{error}</Notice>}
    </Card>
  );
}
