"use client";

import { useState } from "react";
import { Button, Card, Notice } from "@/components/ui";

export type Purchase = { id: string; name: string; brand: string | null; color: string | null; size: string | null; price: number | null; quantity: number; ordered_on: string | null };
type State = "adding" | "skipping" | "added" | "skipped" | { error: string };

const day = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

export default function PurchaseList({ items }: { items: Purchase[] }) {
  const [state, setState] = useState<Record<string, State>>({});

  async function send(id: string, action: "add" | "skip") {
    const set = (s: State) => setState((p) => ({ ...p, [id]: s }));
    set(action === "add" ? "adding" : "skipping");
    try {
      const r = await fetch("/api/closet/purchases", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id, action }) });
      if (r.ok) return set(action === "add" ? "added" : "skipped");
      const j = await r.json().catch(() => null);
      set({ error: j?.detail ?? "Couldn't save that. Try again." });
    } catch {
      set({ error: "Couldn't reach Valette. Check your connection and try again." });
    }
  }

  return (
    <ul className="space-y-3">
      {items.map((p) => {
        const s = state[p.id];
        const busy = s === "adding" || s === "skipping";
        const done = s === "added" || s === "skipped";
        const label = [p.name, p.color].filter(Boolean).join(", ");
        const facts = [p.brand, p.color, p.size && `size ${p.size}`, p.quantity > 1 && `${p.quantity} bought`, p.price != null && `$${p.price.toFixed(2)}${p.quantity > 1 ? " each" : ""}`];
        return (
          <Card as="li" key={p.id} className="space-y-3">
            <div>
              <h2 className="text-[15px] font-semibold">{p.name}</h2>
              <p className="text-[13px] text-stone-500">{facts.filter(Boolean).join(" · ")}</p>
              {p.ordered_on && <p className="text-[13px] text-stone-500">Ordered {day(p.ordered_on)}</p>}
            </div>
            <div role="status">{done && <p className="text-sm font-medium text-stone-700">{s === "added" ? "Added to your closet" : "Skipped"}</p>}</div>
            {!done && (
              <div className="flex gap-2">
                <Button type="button" disabled={busy} aria-busy={s === "adding" || undefined} aria-label={`Add to closet: ${label}`} onClick={() => send(p.id, "add")}>
                  {s === "adding" ? "Adding…" : "Add to closet"}
                </Button>
                <Button type="button" variant="quiet" disabled={busy} aria-label={`Skip: ${label}`} onClick={() => send(p.id, "skip")}>
                  Skip
                </Button>
              </div>
            )}
            {typeof s === "object" && <Notice tone="error">{s.error}</Notice>}
          </Card>
        );
      })}
    </ul>
  );
}
