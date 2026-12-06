import { createClient } from "@/lib/supabase/server";
import { loadRecommendation } from "@/lib/today/recommend";
import { ButtonLink, EmptyState, PageHeader } from "@/components/ui";
import AskClient from "./AskClient";

export default async function AskPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const [{ count: closetSize }, { data: latest }] = await Promise.all([
    supabase
      .from("closet_items")
      .select("id", { count: "exact", head: true })
      .eq("user_id", user!.id)
      .neq("status", "gone"),
    supabase
      .from("recommendations")
      .select("id")
      .eq("user_id", user!.id)
      .eq("kind", "ask")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);
  const initial = latest
    ? await loadRecommendation(supabase, user!.id, latest.id as string)
    : null;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Ask"
        subtitle="For days that aren't routine. Say it the way you'd text a friend."
      />
      {(closetSize ?? 0) < 3 ? (
        // Same bar as Today: under three pieces there is nothing to pick from yet.
        <EmptyState
          title="add a few pieces first"
          body="Ask picks from your own clothes. Tick the basics you own and it can start answering."
          action={
            <>
              <ButtonLink href="/closet/basics" variant="secondary" size="sm">
                Tick your basics
              </ButtonLink>
              <ButtonLink href="/closet/new" variant="quiet" size="sm">
                Add a piece
              </ButtonLink>
            </>
          }
        />
      ) : (
        <AskClient initial={initial} />
      )}
    </div>
  );
}
