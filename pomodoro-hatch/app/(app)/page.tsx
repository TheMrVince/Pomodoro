import { Suspense } from "react";
import Timer from "@/components/Timer";
import StatsPanel from "@/components/StatsPanel";
import NotesPanel from "@/components/NotesPanel";
import TodoPanel from "@/components/TodoPanel";
import { createClient } from "@/lib/supabase/server";
import {
  DEFAULT_SESSIONS_NEEDED,
  type ActiveSession,
  type EggSnapshot,
  type SessionSummary,
} from "@/lib/game";

// This component reads from the database, so it can only run when a real
// visitor's request arrives. It looks up the user's current egg and any
// session still in progress, and hands both to the Timer as props.
async function TimerWithEgg() {
  // The USER client: Row Level Security only lets us see this user's rows.
  const supabase = await createClient();

  // The active egg is the one that has not hatched yet. The unique index we
  // made in the database guarantees a user has at most one.
  const { data: egg, error: eggError } = await supabase
    .from("eggs")
    .select("id, sessions_needed")
    .is("hatched_at", null)
    .maybeSingle();

  if (eggError) {
    console.error("home: could not load egg", eggError);
  }

  // Progress is counted from completed sessions, never stored.
  let progress = 0;
  if (egg) {
    const { count, error: countError } = await supabase
      .from("focus_sessions")
      .select("id", { count: "exact", head: true })
      .eq("egg_id", egg.id)
      .eq("status", "completed");

    if (countError) {
      console.error("home: could not count sessions", countError);
    }
    progress = count ?? 0;
  }

  const initialEgg: EggSnapshot = {
    progress,
    needed: egg?.sessions_needed ?? DEFAULT_SESSIONS_NEEDED,
  };

  // Is there a session still marked "running"? If the user refreshed or
  // closed the tab mid-session, this is how the timer finds its way back.
  // (startSession keeps at most one running, but we take the newest to be safe.)
  const { data: running, error: runningError } = await supabase
    .from("focus_sessions")
    .select(
      "id, task, started_at, duration_seconds, session_categories(category_id)",
    )
    .eq("status", "running")
    .order("started_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (runningError) {
    console.error("home: could not load running session", runningError);
  }

  let initialSession: ActiveSession | null = null;
  if (running) {
    const elapsedMs = Date.now() - new Date(running.started_at).getTime();
    initialSession = {
      id: running.id,
      task: running.task ?? "",
      categoryIds: (running.session_categories ?? []).map(
        (link) => link.category_id,
      ),
      remainingMs: running.duration_seconds * 1000 - elapsedMs,
      durationSeconds: running.duration_seconds,
    };
  }

  // The list of categories for the picker. Everyone sees the same rows, but
  // we still read them here (inside Suspense) because the query needs the
  // visitor's login. Sorted so the picker order is stable.
  const { data: categories, error: categoriesError } = await supabase
    .from("categories")
    .select("id, name, group_name")
    .order("sort_order");

  if (categoriesError) {
    console.error("home: could not load categories", categoriesError);
  }

  // Data for the side panels. The 200 newest sessions are plenty for "today",
  // "last 7 days" and "recent" (200 half-hour sessions is 100 hours). The
  // browser works out which of them fall on the visitor's own "today".
  const { data: sessionRows, error: sessionsError } = await supabase
    .from("focus_sessions")
    .select(
      "id, task, status, started_at, duration_seconds, session_categories(categories(id, name))",
    )
    .order("started_at", { ascending: false })
    .limit(200);

  if (sessionsError) {
    console.error("home: could not load sessions", sessionsError);
  }

  const sessions: SessionSummary[] = (sessionRows ?? []).map((row) => ({
    id: row.id,
    task: row.task,
    status: row.status,
    startedAt: row.started_at,
    durationSeconds: row.duration_seconds,
    // Each link row embeds its category. Depending on how Supabase describes
    // the relationship, that arrives as one object or a one-item list, so we
    // accept both and flatten to a plain list of {id, name}.
    categories: (row.session_categories ?? []).flatMap((link) =>
      Array.isArray(link.categories)
        ? link.categories
        : link.categories
          ? [link.categories]
          : [],
    ),
  }));

  const { data: notesRow, error: notesError } = await supabase
    .from("notes")
    .select("content")
    .maybeSingle();

  if (notesError) {
    console.error("home: could not load notes", notesError);
  }

  const { data: todoRows, error: todosError } = await supabase
    .from("todos")
    .select("id, text, done")
    .order("created_at");

  if (todosError) {
    console.error("home: could not load todos", todosError);
  }

  // The Timer places these on the right of the screen, top to bottom:
  // today's focus, time by category, to-do list, quick notes.
  return (
    <Timer
      initialEgg={initialEgg}
      initialSession={initialSession}
      categories={categories ?? []}
      statsPanel={<StatsPanel sessions={sessions} />}
      toolsPanel={
        // A fragment (no wrapper element), so the Timer controls the spacing
        // between these two boxes.
        <>
          <TodoPanel initialTodos={todoRows ?? []} />
          <NotesPanel initialContent={notesRow?.content ?? ""} />
        </>
      }
    />
  );
}

// Shown for a moment while the server looks up the egg.
function TimerSkeleton() {
  return (
    <section
      aria-busy="true"
      className="mx-auto flex min-h-[calc(100vh-3.5rem)] w-full max-w-md flex-col items-center justify-center gap-6 px-6 py-10"
    >
      <p className="text-base">Loading your egg...</p>
    </section>
  );
}

export default function Home() {
  return (
    <Suspense fallback={<TimerSkeleton />}>
      <TimerWithEgg />
    </Suspense>
  );
}