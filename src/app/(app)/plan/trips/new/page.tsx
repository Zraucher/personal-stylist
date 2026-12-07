import { createClient } from "@/lib/supabase/server";
import { localDate } from "@/lib/today/weather";
import Link from "next/link";
import { Notice, PageHeader } from "@/components/ui";
import TripForm from "./TripForm";

export const metadata = { title: "Plan a trip · valette" };

export default async function NewTripPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const [{ data: prof }, { count: closetSize }] = await Promise.all([
    supabase.from("profiles").select("timezone").eq("id", user!.id).maybeSingle(),
    supabase.from("closet_items").select("id", { count: "exact", head: true }).eq("user_id", user!.id).neq("status", "gone"),
  ]);
  const today = localDate((prof?.timezone as string | null) ?? null);
  return (
    <div className="space-y-6">
      <PageHeader
        back={{ href: "/plan", label: "Plan" }}
        title="Plan a trip"
        subtitle="We check the weather there, build a look for every day from your closet, and reuse pieces so you pack less."
      />
      {(closetSize ?? 0) < 6 ? (
        // Same bar as Plan: with fewer pieces every look would come back empty.
        <Notice tone="warn">
          Trips need a few tops, bottoms and shoes.{" "}
          <Link href="/closet/basics" className="font-semibold underline underline-offset-2">
            Tick your basics
          </Link>{" "}
          to get started.
        </Notice>
      ) : (
        <TripForm today={today} />
      )}
    </div>
  );
}
