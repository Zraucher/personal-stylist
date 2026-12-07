import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { isAdmin } from "@/lib/admin";
import { isoDaysAgo } from "@/lib/time";
import { AI_DAILY_USD } from "@/lib/ai/cost";
import { EmptyState, ListCard, PageHeader } from "@/components/ui";
import { AdminNav } from "../AdminNav";

export const metadata: Metadata = { title: "AI spend · valette", robots: { index: false } };
export const dynamic = "force-dynamic";

const usd = (n: number) => `$${n.toFixed(2)}`;

// Admin only (ADMIN_EMAILS). Everyone else gets a plain 404.
export default async function SpendAdminPage() {
  const {
    data: { user },
  } = await (await createClient()).auth.getUser();
  if (!isAdmin(user?.email)) notFound();

  const today = isoDaysAgo(0).slice(0, 10);
  const since = isoDaysAgo(6).slice(0, 10);
  const db = createAdminClient();
  const { data: rows } = await db.from("ai_spend").select("user_id, day, usd").gte("day", since);

  const people = new Map<string, { today: number; week: number }>();
  for (const r of rows ?? []) {
    const p = people.get(r.user_id as string) ?? { today: 0, week: 0 };
    const v = Number(r.usd);
    p.week += v;
    if (r.day === today) p.today += v;
    people.set(r.user_id as string, p);
  }
  const ids = [...people.keys()];
  const { data: profs } = ids.length ? await db.from("profiles").select("id, email").in("id", ids) : { data: [] };
  const email = new Map((profs ?? []).map((p) => [p.id as string, (p.email as string | null) ?? "unknown"]));
  const list = [...people.entries()].sort((a, b) => b[1].today - a[1].today || b[1].week - a[1].week);
  const totalToday = list.reduce((s, [, p]) => s + p.today, 0);
  const totalWeek = list.reduce((s, [, p]) => s + p.week, 0);

  return (
    <main className="mx-auto max-w-3xl space-y-6 px-5 py-8">
      <PageHeader
        eyebrow="admin"
        title="AI spend"
        subtitle={`Claude, try-ons and Firecrawl, per person. Days are UTC; the cap is ${usd(AI_DAILY_USD)} a day. Today ${usd(totalToday)}, last 7 days ${usd(totalWeek)}.`}
      />
      <AdminNav current="spend" />
      {!list.length ? (
        <EmptyState title="No spend in the last 7 days" />
      ) : (
        <ListCard>
          {list.map(([id, p]) => (
            <li key={id} className="flex items-center justify-between gap-3 py-3 text-sm">
              <span className="min-w-0 truncate text-stone-700">{email.get(id) ?? id}</span>
              <span className="shrink-0 tabular-nums text-stone-700">
                <span className={p.today >= AI_DAILY_USD ? "font-semibold text-red-700" : ""}>{usd(p.today)} today</span>
                <span className="text-stone-500"> · {usd(p.week)} 7 days</span>
              </span>
            </li>
          ))}
        </ListCard>
      )}
    </main>
  );
}
