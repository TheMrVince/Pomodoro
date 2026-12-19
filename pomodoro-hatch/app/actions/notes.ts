"use server";

import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { MAX_NOTES_LENGTH } from "@/lib/game";

export type SaveNotesResult = { ok: true } | { ok: false; error: string };

// Saves the user's quick-notes scratchpad. Like every Server Action this is a
// public endpoint, so we check the user and the input before writing.
export async function saveNotes(content: string): Promise<SaveNotesResult> {
  if (typeof content !== "string") {
    return { ok: false, error: "Invalid notes." };
  }
  if (content.length > MAX_NOTES_LENGTH) {
    return { ok: false, error: "Your notes are too long." };
  }

  const supabase = await createClient();
  const { data: authData } = await supabase.auth.getClaims();
  const userId = authData?.claims?.sub;

  if (!userId) {
    return { ok: false, error: "Please log in first." };
  }

  // "upsert" = insert the row, or update it if this user already has one.
  // user_id comes from the verified login, never from the browser.
  const admin = createAdminClient();
  const { error } = await admin.from("notes").upsert({
    user_id: userId,
    content,
    updated_at: new Date().toISOString(),
  });

  if (error) {
    console.error("saveNotes: could not save", error);
    return { ok: false, error: "Could not save your notes." };
  }

  return { ok: true };
}
