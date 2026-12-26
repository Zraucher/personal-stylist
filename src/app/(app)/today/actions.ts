"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { localDate } from "@/lib/today/weather";
import { recordWear } from "@/lib/wear";
import { loadWeekState, savePlanDay } from "@/lib/plan/server";
import { checkOutfit } from "@/lib/outfit/composition";
import { outfitName, type Occasion } from "@/lib/today/candidates";
import { loadCloset } from "@/lib/today/recommend";
import { createAdminClient } from "@/lib/supabase/admin";
import { editorPieces } from "../lab/closet";
import type { LabPiece } from "../lab/piece";

const Input = z.object({
  recommendationId: z.string().uuid(),
  outfitId: z.string().uuid(),
  type: z.enum(["wore", "skipped", "disliked", "benchmark", "failure"]),
  note: z.string().trim().max(400).optional(),
});

/**
 * Feedback on a recommended outfit. Wore marks the day's choice, updates last worn and
 * nudges affinity up; Not me nudges it down; "Exactly me" and "Felt like a costume"
 * become benchmarks the vibe check sees next time.
 */
export async function respondToOutfit(raw: z.input<typeof Input>): Promise<{ ok: true } | { ok: false; error: string }> {
  const p = Input.safeParse(raw);
  if (!p.success) return { ok: false, error: "Couldn't save that. Try again." };
  const { recommendationId, outfitId, type, note } = p.data;

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "You're signed out. Sign in again to save this." };

  const { data: outfit } = await supabase.from("outfits").select("id, name, item_ids, composition_notes").eq("id", outfitId).eq("user_id", user.id).maybeSingle();
  if (!outfit) return { ok: false, error: "That outfit isn't in your closet anymore." };
  const itemIds = (outfit.item_ids as string[]) ?? [];

  const { error } = await supabase.from("feedback").insert({ user_id: user.id, target: "outfit", target_id: outfitId, type, note: note || null });
  if (error) {
    console.error("respondToOutfit: feedback insert failed", error.message);
    return { ok: false, error: "Couldn't save that. Try again." };
  }

  if (type === "wore") {
    const { data: prof } = await supabase.from("profiles").select("timezone").eq("id", user.id).maybeSingle();
    const today = localDate((prof?.timezone as string | null) ?? null);
    await recordWear(supabase, user.id, itemIds, today, { outfitId, affinity: 0.5 });
    await supabase.from("recommendations").update({ chosen_outfit_id: outfitId }).eq("id", recommendationId).eq("user_id", user.id);
  }
  if (type === "disliked") {
    const { data: rows } = await supabase.from("closet_items").select("id, affinity").in("id", itemIds).eq("user_id", user.id);
    for (const r of rows ?? []) {
      const affinity = Math.max(-5, Math.min(5, Number(r.affinity ?? 0) - 0.5));
      await supabase.from("closet_items").update({ affinity }).eq("id", r.id).eq("user_id", user.id);
    }
  }

  if (type === "benchmark" || type === "failure") {
    await supabase.from("benchmarks").insert({
      user_id: user.id,
      label: (outfit.name as string) ?? "Outfit",
      why_it_works: note || (outfit.composition_notes as string | null) || (type === "benchmark" ? "Felt exactly like me." : "Felt like a costume."),
      polarity: type === "benchmark" ? "positive" : "negative",
    });
  }

  revalidatePath("/today");
  return { ok: true };
}

/** Every closet piece, for changing the outfit of the day. Loaded when editing opens, so Today stays quick. */
export async function loadEditorCloset(): Promise<LabPiece[] | null> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return user ? editorPieces(supabase, await loadCloset(supabase, user.id)) : null;
}

const Edit = z.object({ date: z.string().max(10), itemIds: z.array(z.string().uuid()).min(2).max(10) });

/** Replace the pieces in the outfit of the day. Nothing is planned and no picture is made. */
export async function editDailyOutfit(raw: z.input<typeof Edit>): Promise<{ ok: true } | { ok: false; error: string }> {
  const p = Edit.safeParse(raw);
  if (!p.success) return { ok: false, error: "Pick between 2 and 10 pieces." };
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "You're signed out. Sign in again to save this." };

  const ids = [...new Set(p.data.itemIds)];
  // loadCloset only returns this person's pieces, so anyone else's id is simply not found.
  const [closet, { data: prof }] = await Promise.all([loadCloset(supabase, user.id), supabase.from("profiles").select("timezone").eq("id", user.id).maybeSingle()]);
  if (p.data.date !== localDate((prof?.timezone as string | null) ?? null)) return { ok: false, error: "It's a new day. Reload the page for today's outfit." };
  const items = ids.flatMap((id) => closet.find((c) => c.id === id) ?? []);
  if (ids.length < 2 || items.length !== ids.length) return { ok: false, error: "Some of those pieces aren't in your closet anymore. Pick others." };

  // People can only read daily_outfits, so the service role writes it, for this person's row only.
  const { data, error } = await createAdminClient()
    .from("daily_outfits")
    .update({ item_ids: ids, name: outfitName(items).slice(0, 120) })
    .eq("user_id", user.id)
    .eq("date", p.data.date)
    .select("id");
  if (error || !data?.length) {
    if (error) console.error("editDailyOutfit failed", error.message);
    return { ok: false, error: "Couldn't save that. Try again." };
  }
  return { ok: true };
}

/** "Wear this" on the outfit of the day: plans it for today through the same path as the Plan page. */
export async function wearDailyOutfit(): Promise<{ ok: true } | { ok: false; error: string }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "You're signed out. Sign in again to save this." };

  try {
    const s = await loadWeekState(supabase, user.id);
    const { data: daily } = await supabase.from("daily_outfits").select("item_ids, occasion").eq("user_id", user.id).eq("date", s.today).maybeSingle();
    if (!daily) return { ok: false, error: "Today's pick isn't ready. Reload the page and try again." };
    if (s.plans.get(s.today)?.worn) return { ok: false, error: "You've already worn today's outfit." };
    const ids = (daily.item_ids as string[]) ?? [];
    const items = ids.map((id) => s.closet.find((p) => p.id === id)).filter((p): p is NonNullable<typeof p> => !!p);
    if (items.length !== ids.length) return { ok: false, error: "A piece in this outfit has left your closet. Pick outfits below instead." };
    await savePlanDay(supabase, user.id, s, s.today, daily.occasion as Occasion, { items, composition: checkOutfit(items, s.ctx.scoreColor, s.ctx.scoreStyle), score: 0, layered: false });
  } catch (e) {
    console.error("wearDailyOutfit failed", e);
    return { ok: false, error: "Couldn't save that. Try again." };
  }
  revalidatePath("/today");
  return { ok: true };
}
