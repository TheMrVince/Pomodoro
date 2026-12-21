"use server";

import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  DEFAULT_SESSIONS_NEEDED,
  MAX_CATEGORIES_PER_SESSION,
  MIN_CATEGORIES_PER_SESSION,
  RATING_MAX,
  RATING_MIN,
} from "@/lib/game";

// How long a session lasts. The SERVER owns this number, so the browser
// cannot change it. For testing, put SESSION_DURATION_SECONDS=10 in
// .env.local (and remove it again when you are done).
const DURATION_SECONDS =
  Number(process.env.SESSION_DURATION_SECONDS) || 30 * 60;

// How likely each rarity is. The numbers are weights: bigger = more likely.
// They add up to 100 here, so you can read them as percentages.
const RARITY_WEIGHTS = [
  { rarity: "common", weight: 60 },
  { rarity: "uncommon", weight: 25 },
  { rarity: "rare", weight: 12 },
  { rarity: "legendary", weight: 3 },
];

// ---------------------------------------------------------------------
// Types: the shapes of what these actions send back to the browser.
// ---------------------------------------------------------------------
export type StartSessionResult =
  | { ok: true; sessionId: string; durationSeconds: number }
  | { ok: false; error: string };

export type HatchedCreature = {
  name: string;
  rarity: string;
  description: string | null;
};

export type CompleteSessionResult =
  | {
      ok: true;
      progress: number;
      sessionsNeeded: number;
      hatched: HatchedCreature | null; // null means "no hatch this time"
    }
  | { ok: false; error: string };

// =====================================================================
// startSession
// =====================================================================
export async function startSession(
  task: string,
  categoryIds: string[],
): Promise<StartSessionResult> {
  // Step 1: Who is asking? The user client reads the login cookie.
  const supabase = await createClient();
  const { data: authData } = await supabase.auth.getClaims();
  const userId = authData?.claims?.sub;

  if (!userId) {
    return { ok: false, error: "Please log in first." };
  }

  // Public endpoint: check the categories before changing anything, so a bad
  // request cannot even abandon the user's running session. We only check the
  // SHAPE here (a list of text ids, within the limits). Whether each id is a
  // real category is checked by the database's foreign key when we save.
  const uniqueCategoryIds = Array.isArray(categoryIds)
    ? [...new Set(categoryIds.filter((id) => typeof id === "string" && id))]
    : [];

  // The task name is required too. Trim first, so a name made of spaces
  // does not count as "named".
  const cleanTask = typeof task === "string" ? task.trim().slice(0, 100) : "";
  if (cleanTask.length === 0) {
    return { ok: false, error: "Name your task first." };
  }

  if (uniqueCategoryIds.length < MIN_CATEGORIES_PER_SESSION) {
    return { ok: false, error: "Pick at least one category." };
  }
  if (uniqueCategoryIds.length > MAX_CATEGORIES_PER_SESSION) {
    return {
      ok: false,
      error: `Pick at most ${MAX_CATEGORIES_PER_SESSION} categories.`,
    };
  }

  // From here on we use the admin client, which skips Row Level Security.
  // That is safe only because we have just verified who the user is, and
  // because we always set user_id ourselves instead of trusting the browser.
  const admin = createAdminClient();

  // Step 2: Tidy up. If an earlier session is still marked "running" (for
  // example, the tab was closed), mark it abandoned so only one is running.
  await admin
    .from("focus_sessions")
    .update({ status: "abandoned" })
    .eq("user_id", userId)
    .eq("status", "running");

  // Step 3: Find this user's active egg (the one with no hatched_at).
  const { data: activeEgg, error: findError } = await admin
    .from("eggs")
    .select("id")
    .eq("user_id", userId)
    .is("hatched_at", null)
    .maybeSingle();

  if (findError) {
    console.error("startSession: could not look up egg", findError);
    return { ok: false, error: "Could not load your egg." };
  }

  let eggId = activeEgg?.id;

  // No active egg yet? Make a new one.
  if (!eggId) {
    const { data: newEgg, error: createError } = await admin
      .from("eggs")
      .insert({ user_id: userId })
      .select("id")
      .single();

    if (createError || !newEgg) {
      console.error("startSession: could not create egg", createError);
      return { ok: false, error: "Could not create your egg." };
    }
    eggId = newEgg.id;
  }

  // Step 4: Save the session and its categories in ONE database transaction
  // (the start_focus_session function), so a session can never exist without
  // its categories. We do NOT send started_at. The database fills it in with
  // its own clock, so the browser cannot fake a start time.
  const { data: sessionId, error: insertError } = await admin.rpc(
    "start_focus_session",
    {
      p_user_id: userId,
      p_egg_id: eggId,
      p_task: cleanTask,
      p_duration: DURATION_SECONDS,
      p_category_ids: uniqueCategoryIds,
    },
  );

  if (insertError || !sessionId) {
    // 23503 = foreign key violation: one of the ids is not a real category.
    if (insertError?.code === "23503") {
      return { ok: false, error: "That category does not exist." };
    }
    console.error("startSession: could not save session", insertError);
    return { ok: false, error: "Could not start your session." };
  }

  return {
    ok: true,
    sessionId: sessionId as string,
    durationSeconds: DURATION_SECONDS,
  };
}

// =====================================================================
// Helpers for hatching (not exported, so only this file can use them)
// =====================================================================

// Weighted random: roll a number up to the total weight, then walk down
// the list subtracting each weight until the roll lands inside one.
function rollRarity(): string {
  const total = RARITY_WEIGHTS.reduce((sum, r) => sum + r.weight, 0);
  let roll = Math.random() * total;

  for (const { rarity, weight } of RARITY_WEIGHTS) {
    if (roll < weight) return rarity;
    roll -= weight;
  }
  return RARITY_WEIGHTS[0].rarity; // safety net, should never be reached
}

// Pick the rarity first, then a random species of that rarity.
// If that rarity has no species yet, fall back to any species.
async function pickSpeciesId(
  admin: ReturnType<typeof createAdminClient>,
): Promise<string | null> {
  const rarity = rollRarity();

  const { data: sameRarity } = await admin
    .from("species")
    .select("id")
    .eq("rarity", rarity);

  let pool = sameRarity ?? [];

  if (pool.length === 0) {
    const { data: anySpecies } = await admin.from("species").select("id");
    pool = anySpecies ?? [];
  }

  if (pool.length === 0) return null;
  return pool[Math.floor(Math.random() * pool.length)].id;
}

// =====================================================================
// completeSession: the browser says "my timer finished". The server
// checks whether that is actually true before counting it, and hatches
// the egg if this session filled it.
// =====================================================================

// The browser's timer starts a moment AFTER the database stamps started_at
// (the request has to travel back first), and the app server and the
// database have slightly different clocks. This small allowance covers both,
// so honest users are never refused by a fraction of a second.
const GRACE_MS = 5000;

export async function completeSession(
  sessionId: string,
): Promise<CompleteSessionResult> {
  // Public endpoint: never assume the input is what we expect.
  if (typeof sessionId !== "string" || sessionId.length === 0) {
    return { ok: false, error: "Invalid session." };
  }

  // Step 1: Who is asking?
  const supabase = await createClient();
  const { data: authData } = await supabase.auth.getClaims();
  const userId = authData?.claims?.sub;

  if (!userId) {
    return { ok: false, error: "Please log in first." };
  }

  const admin = createAdminClient();

  // Step 2: Load the session, but only if it belongs to THIS user. If
  // someone sends another person's session ID, nothing comes back.
  const { data: session, error: loadError } = await admin
    .from("focus_sessions")
    .select("id, egg_id, status, started_at, duration_seconds")
    .eq("id", sessionId)
    .eq("user_id", userId)
    .maybeSingle();

  if (loadError) {
    console.error("completeSession: could not load session", loadError);
    return { ok: false, error: "Could not load your session." };
  }
  if (!session) {
    return { ok: false, error: "Session not found." };
  }
  if (session.status !== "running") {
    return { ok: false, error: "This session is no longer running." };
  }

  // Step 3: Did enough REAL time pass? started_at came from the database's
  // clock, and nothing the browser sends can change it.
  const elapsedMs = Date.now() - new Date(session.started_at).getTime();
  const requiredMs = session.duration_seconds * 1000 - GRACE_MS;

  if (elapsedMs < requiredMs) {
    return {
      ok: false,
      error: "That finished too quickly, so it can't be counted.",
    };
  }

  // Step 4: Mark it completed. The extra .eq("status", "running") means the
  // change only happens if the session is STILL running at this moment, so
  // two requests at once can't both count the same session.
  const { data: updated, error: updateError } = await admin
    .from("focus_sessions")
    .update({ status: "completed", completed_at: new Date().toISOString() })
    .eq("id", session.id)
    .eq("status", "running")
    .select("id");

  if (updateError) {
    console.error("completeSession: could not update session", updateError);
    return { ok: false, error: "Could not save your session." };
  }
  if (!updated || updated.length === 0) {
    return { ok: false, error: "This session was already counted." };
  }

  // Step 5: Work out the egg's progress by COUNTING completed sessions.
  // (There is no stored counter, so it can never disagree with the sessions.)
  if (!session.egg_id) {
    return {
      ok: true,
      progress: 0,
      sessionsNeeded: DEFAULT_SESSIONS_NEEDED,
      hatched: null,
    };
  }

  const { count, error: countError } = await admin
    .from("focus_sessions")
    .select("id", { count: "exact", head: true })
    .eq("egg_id", session.egg_id)
    .eq("status", "completed");

  const { data: egg, error: eggError } = await admin
    .from("eggs")
    .select("sessions_needed")
    .eq("id", session.egg_id)
    .single();

  if (countError || eggError || !egg) {
    console.error(
      "completeSession: could not read progress",
      countError,
      eggError,
    );
    return { ok: false, error: "Saved, but could not read egg progress." };
  }

  const progress = count ?? 0;
  const sessionsNeeded = egg.sessions_needed;

  // Not full yet: report progress and stop here.
  if (progress < sessionsNeeded) {
    return { ok: true, progress, sessionsNeeded, hatched: null };
  }

  // Step 6: The egg is full, so it hatches. Our code chooses the creature...
  const speciesId = await pickSpeciesId(admin);
  if (!speciesId) {
    console.error("completeSession: the species table is empty");
    return {
      ok: false,
      error:
        "Your session was saved, but there are no creatures to hatch yet. It will retry after your next session.",
    };
  }

  // ...and the database function saves the hatch as ONE transaction:
  // mark the egg hatched AND add the creature, or neither.
  const { data: hatchRows, error: hatchError } = await admin.rpc("hatch_egg", {
    p_egg_id: session.egg_id,
    p_user_id: userId,
    p_species_id: speciesId,
  });

  if (hatchError) {
    if (hatchError.message.includes("egg_not_available")) {
      return { ok: false, error: "This egg has already hatched." };
    }
    console.error("completeSession: hatch failed", hatchError);
    return {
      ok: false,
      error:
        "Your session was saved, but hatching failed. It will retry after your next session.",
    };
  }

  const creature = hatchRows?.[0];
  if (!creature) {
    return {
      ok: false,
      error: "Your session was saved, but the hatch result was missing.",
    };
  }

  return {
    ok: true,
    progress,
    sessionsNeeded,
    hatched: {
      name: creature.species_name,
      rarity: creature.species_rarity,
      description: creature.species_description,
    },
  };
}

// =====================================================================
// abandonSession: the user pressed "Give up". Record it, so that a page
// refresh does not bring the session back.
// =====================================================================
export type AbandonSessionResult =
  | { ok: true }
  | { ok: false; error: string };

export async function abandonSession(
  sessionId: string,
): Promise<AbandonSessionResult> {
  // Public endpoint: never assume the input is what we expect.
  if (typeof sessionId !== "string" || sessionId.length === 0) {
    return { ok: false, error: "Invalid session." };
  }

  // Who is asking?
  const supabase = await createClient();
  const { data: authData } = await supabase.auth.getClaims();
  const userId = authData?.claims?.sub;

  if (!userId) {
    return { ok: false, error: "Please log in first." };
  }

  // Only THIS user's session, and only if it is still running. If it has
  // already finished, this matches nothing, which is fine.
  const admin = createAdminClient();
  const { error } = await admin
    .from("focus_sessions")
    .update({ status: "abandoned" })
    .eq("id", sessionId)
    .eq("user_id", userId)
    .eq("status", "running");

  if (error) {
    console.error("abandonSession: could not update session", error);
    return { ok: false, error: "Could not give up the session." };
  }

  return { ok: true };
}
// =====================================================================
// saveSessionResults: the after-session questions. Two answers, each a whole
// number from 1 to 10. Like every Server Action this is a public endpoint, so
// we check the numbers ourselves instead of trusting the form.
// =====================================================================
export type SaveSessionResultsResult =
  | { ok: true }
  | { ok: false; error: string };

function isValidRating(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= RATING_MIN &&
    value <= RATING_MAX
  );
}

export async function saveSessionResults(
  sessionId: string,
  satisfaction: number,
  awakeness: number,
): Promise<SaveSessionResultsResult> {
  if (typeof sessionId !== "string" || sessionId.length === 0) {
    return { ok: false, error: "Invalid session." };
  }
  if (!isValidRating(satisfaction) || !isValidRating(awakeness)) {
    return {
      ok: false,
      error: `Pick a number from ${RATING_MIN} to ${RATING_MAX} for both questions.`,
    };
  }

  // Who is asking?
  const supabase = await createClient();
  const { data: authData } = await supabase.auth.getClaims();
  const userId = authData?.claims?.sub;

  if (!userId) {
    return { ok: false, error: "Please log in first." };
  }

  // Only THIS user's session, only if it was really finished, and only if it
  // has not been rated yet (.is("satisfaction", null)), so the answers are
  // given once and cannot be rewritten later. Both answers are saved
  // together in one update.
  const admin = createAdminClient();
  const { data: updated, error } = await admin
    .from("focus_sessions")
    .update({ satisfaction, awakeness })
    .eq("id", sessionId)
    .eq("user_id", userId)
    .eq("status", "completed")
    .is("satisfaction", null)
    .select("id");

  if (error) {
    console.error("saveSessionResults: could not save", error);
    return { ok: false, error: "Could not save your answers." };
  }
  if (!updated || updated.length === 0) {
    return { ok: false, error: "This session can't be rated (or already was)." };
  }

  return { ok: true };
}
