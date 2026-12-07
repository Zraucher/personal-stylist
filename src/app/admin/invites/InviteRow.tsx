"use client";

import { useActionState, useEffect, useState } from "react";
import { Button, ListCard } from "@/components/ui";
import { inviteFromWaitlist, type InviteState } from "./actions";

/** Rows leave the list once invited, so the list itself says who was just sent. */
export function InviteList({ rows }: { rows: Array<{ email: string; label: string; invited: boolean }> }) {
  const [sent, setSent] = useState<string[]>([]);
  return (
    <>
      <p role="status" aria-live="polite" className="text-sm text-stone-700 empty:hidden">
        {sent.length ? `Invited ${sent.join(", ")}.` : ""}
      </p>
      {rows.length > 0 && (
        <ListCard>
          {rows.map((r) => (
            <li key={r.email} className="py-3">
              <InviteRow {...r} onSent={() => setSent((s) => (s.includes(r.email) ? s : [...s, r.email]))} />
            </li>
          ))}
        </ListCard>
      )}
    </>
  );
}

export function InviteRow({ email, label, invited, onSent }: { email: string; label: string; invited: boolean; onSent?: () => void }) {
  const [state, action, pending] = useActionState<InviteState, FormData>(inviteFromWaitlist, { ok: false });
  useEffect(() => {
    if (state.ok) onSent?.();
  }, [state, onSent]);
  return (
    <form action={action} className="space-y-1">
      <input type="hidden" name="email" value={email} />
      <div className="flex w-full items-center justify-between gap-3">
        <span className="min-w-0 truncate text-sm">{label}</span>
        <Button type="submit" size="sm" variant={invited ? "secondary" : "primary"} disabled={pending}>
          {pending ? "Sending" : invited ? "Resend" : "Invite"}
        </Button>
      </div>
      {state.error && <p role="alert" className="text-sm text-red-700">{state.error}</p>}
    </form>
  );
}
