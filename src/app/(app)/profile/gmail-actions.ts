"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { revoke } from "@/lib/gmail/google";
import { open } from "@/lib/gmail/seal";

/** Stop the weekly scan: forget the token and anything still waiting, and hand the permission back to Google. */
export async function disconnectGmail(): Promise<{ ok: true } | { ok: false; error: string }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "You're signed out. Sign in again to do this." };
  const admin = createAdminClient();
  const { data: link, error } = await admin.from("gmail_links").delete().eq("user_id", user.id).select("token_enc").maybeSingle();
  const { error: queueError } = await admin.from("found_purchases").delete().eq("user_id", user.id).eq("status", "pending");
  if (error || queueError) return { ok: false, error: "Couldn't disconnect. Try again." };
  if (link) {
    // Best effort: our copy is already gone.
    try {
      await revoke(open(link.token_enc as string, process.env.GOOGLE_CLIENT_SECRET!, user.id));
    } catch {
      console.error("gmail revoke failed");
    }
  }
  revalidatePath("/profile");
  revalidatePath("/closet");
  return { ok: true };
}
