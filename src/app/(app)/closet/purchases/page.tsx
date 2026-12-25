import { createClient } from "@/lib/supabase/server";
import { ButtonLink, EmptyState, PageHeader } from "@/components/ui";
import PurchaseList, { type Purchase } from "./PurchaseList";

export const metadata = { title: "New purchases · valette" };

export default async function PurchasesPage() {
  const supabase = await createClient();
  const { data } = await supabase
    .from("found_purchases")
    .select("id, name, brand, color, size, price, quantity, ordered_on")
    .eq("status", "pending")
    .order("ordered_on", { ascending: false })
    .order("name");
  const items = (data ?? []).map((r) => ({ ...r, price: r.price != null ? Number(r.price) : null })) as Purchase[];
  return (
    <div className="space-y-6">
      <PageHeader title="New purchases" back={{ href: "/closet", label: "Closet" }} subtitle="Clothes we found in your order emails. Add the ones you kept." />
      {items.length === 0 ? (
        <EmptyState title="nothing new" body="Once Gmail is connected on your Profile, we check your order emails once a week." action={<ButtonLink href="/closet">Back to closet</ButtonLink>} />
      ) : (
        <PurchaseList items={items} />
      )}
    </div>
  );
}
