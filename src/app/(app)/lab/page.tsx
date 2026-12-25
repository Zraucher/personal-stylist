import { createClient } from "@/lib/supabase/server";
import { loadStyleContext } from "@/lib/profile/context";
import { loadCloset } from "@/lib/today/recommend";
import { buildCandidates, OCCASIONS, type ClosetPiece, type Occasion } from "@/lib/today/candidates";
import { localDate } from "@/lib/today/weather";
import { SCENARIOS } from "@/lib/gaps/unlock";
import { signedImageUrls } from "@/lib/closet/images";
import { loadRatings } from "@/lib/taste/load";
import { buildTaste } from "@/lib/taste/profile";
import { comboKey, pickStack } from "@/lib/taste/lab";
import { checkOutfit } from "@/lib/outfit/composition";
import { ButtonLink, EmptyState, Notice, PageHeader } from "@/components/ui";
import ClosetSubnav from "../ClosetSubnav";
import LabClient, { type LabOutfit } from "./LabClient";
import type { LabPiece } from "./piece";

const STACK = 10;
type Draft = { items: ClosetPiece[]; occasion: Occasion | null; source: "lab" | "daily"; weather: LabOutfit["weather"]; context: string };

export default async function LabPage({ searchParams }: { searchParams: Promise<{ items?: string; source?: string; occasion?: string }> }) {
  const params = await searchParams;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const uid = user!.id;

  const [ctx, closet, rated, { data: prof }] = await Promise.all([
    loadStyleContext(supabase, uid),
    loadCloset(supabase, uid),
    loadRatings(supabase, uid),
    supabase.from("profiles").select("timezone").eq("id", uid).maybeSingle(),
  ]);
  const today = localDate((prof?.timezone as string | null) ?? null);
  const taste = rated.length ? buildTaste(rated, closet) : undefined;
  const byId = new Map(closet.map((p) => [p.id, p]));
  const seen = new Set(rated.map((r) => comboKey(r.itemIds)));
  const drafts: Draft[] = [];
  let notice: string | null = null;

  // A specific outfit (e.g. the home page's Outfit of the Day). loadCloset only returns this person's pieces.
  if (params.items) {
    const ids = [...new Set(params.items.split(",").map((s) => s.trim()).filter(Boolean))].slice(0, 12);
    const pieces = ids.map((id) => byId.get(id));
    if (ids.length && pieces.every((p): p is ClosetPiece => !!p)) {
      const daily = params.source === "daily";
      drafts.push({
        items: pieces,
        occasion: OCCASIONS.some((o) => o.id === params.occasion) ? (params.occasion as Occasion) : null,
        source: daily ? "daily" : "lab",
        weather: null,
        context: daily ? "Today's outfit" : "This outfit",
      });
      seen.add(comboKey(ids));
    } else {
      notice = "We couldn't find those pieces in your closet, so here are fresh outfits instead.";
    }
  }

  // Fresh combinations: rotate through typical days so occasions vary, skip anything already rated.
  const start = rated.length % SCENARIOS.length;
  const lists = SCENARIOS.map((_, i) => SCENARIOS[(start + i) % SCENARIOS.length]).map((s) => ({
    s,
    cands: buildCandidates(closet, s.day, { occasion: s.occasion, today }, ctx.scoreColor, ctx.scoreStyle, { limit: 40, taste }).candidates,
  }));
  // The pieces in the last stack they rated count as shown, so a bright polo doesn't lead every visit.
  const known = (ids: string[]) => ids.map((id) => byId.get(id)).filter((p): p is ClosetPiece => !!p);
  const recent = [...drafts.map((d) => d.items), ...rated.slice(0, STACK).map((r) => known(r.itemIds))];
  for (const { list, pick } of pickStack(lists.map((l) => l.cands), seen, STACK - drafts.length, recent)) {
    const { s } = lists[list];
    drafts.push({
      items: pick.items,
      occasion: s.occasion,
      source: "lab",
      weather: { feelsMin: s.day.feelsMin, feelsMax: s.day.feelsMax, season: s.day.season, label: s.label },
      context: `For ${s.label}`,
    });
  }

  const path = (p: ClosetPiece) => (p as ClosetPiece & { imagePath?: string | null }).imagePath ?? null;
  const urls = drafts.length ? await signedImageUrls(supabase, closet.map(path)) : {};
  const pieces: LabPiece[] = closet.map((p) => ({ id: p.id, name: p.name, category: p.category, subcategory: p.subcategory, colors: p.colors, url: urls[path(p) ?? ""] ?? null }));
  const outfits: LabOutfit[] = drafts.map((d) => ({
    itemIds: d.items.map((p) => p.id),
    occasion: d.occasion,
    source: d.source,
    weather: d.weather,
    context: d.context,
    check: checkOutfit(d.items, ctx.scoreColor, ctx.scoreStyle),
  }));

  return (
    <div className="space-y-6">
      <PageHeader title="Outfit Lab" subtitle="Start from our suggestion, swap any piece to make it yours, then rate it. Each rating brings your picks and shopping ideas closer to you." />
      <ClosetSubnav />
      {notice && <Notice tone="warn">{notice}</Notice>}
      {outfits.length === 0 ? (
        <EmptyState
          title="nothing new to rate"
          body={closet.length < 3 ? "Add a few tops, bottoms and shoes and we'll start putting outfits together." : "You've rated every outfit we can make right now. Add pieces to get new combinations."}
          action={
            <ButtonLink href="/closet/new" variant="secondary">
              Add a piece
            </ButtonLink>
          }
        />
      ) : (
        <LabClient outfits={outfits} closet={pieces} />
      )}
    </div>
  );
}
