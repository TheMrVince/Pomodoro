import { Suspense } from "react";
import StatsView from "@/components/StatsView";
import { createClient } from "@/lib/supabase/server";
import type { LastCreature, StatsSession } from "@/lib/game";

// How far back we load. The heatmap shows 26 weeks (182 days) plus up to 6
// days to line the grid up with a week, so 190 days covers every chart.
const HISTORY_DAYS = 190;

// Reading the visitor's sessions needs their login, so, like the other pages,
// it lives in a small async component wrapped in <Suspense> below.
async function StatsContent() {
  // The USER client: Row Level Security only returns this user's rows.
  const supabase = await createClient();

  const since = new Date(
    Date.now() - HISTORY_DAYS * 24 * 60 * 60 * 1000,
  ).toISOString();

  // Only sessions that were finished (not given up), newest first. Supabase
  // returns at most 1000 rows per request (the newest 1000 here), which is
  // far more than normal use, so one request is enough.
  const [{ data, error }, creatureResult] = await Promise.all([
    supabase
      .from("focus_sessions")
      .select(
        "id, started_at, duration_seconds, session_categories(categories(id, name, group_name))",
      )
      .eq("status", "completed")
      .gte("started_at", since)
      .order("started_at", { ascending: false })
      .range(0, 999),
    // The newest creature (RLS limits this to the user's own), with its species.
    supabase
      .from("creatures")
      .select("hatched_at, species(name, rarity)")
      .order("hatched_at", { ascending: false })
      .limit(1),
  ]);

  if (error) {
    console.error("stats: could not load sessions", error);
  }
  if (creatureResult.error) {
    console.error("stats: could not load last creature", creatureResult.error);
  }

  // The embedded species may arrive as one object or a one-item list.
  const creatureRow = creatureResult.data?.[0];
  const species = Array.isArray(creatureRow?.species)
    ? creatureRow?.species[0]
    : creatureRow?.species;
  const lastCreature: LastCreature | null =
    creatureRow && species
      ? {
          name: species.name,
          rarity: species.rarity,
          hatchedAt: creatureRow.hatched_at,
        }
      : null;

  const sessions: StatsSession[] = (data ?? []).map((row) => ({
    id: row.id,
    startedAt: row.started_at,
    durationSeconds: row.duration_seconds,
    // Each link row embeds its category. Depending on how Supabase describes
    // the relationship, that arrives as one object or a one-item list, so we
    // accept both and flatten to a plain list.
    categories: (row.session_categories ?? []).flatMap((link) => {
      const found = Array.isArray(link.categories)
        ? link.categories
        : link.categories
          ? [link.categories]
          : [];
      return found.map((c) => ({
        id: c.id,
        name: c.name,
        group: c.group_name,
      }));
    }),
  }));

  return (
    <StatsView
      sessions={sessions}
      lastCreature={lastCreature}
      loadFailed={Boolean(error)}
    />
  );
}

function StatsSkeleton() {
  return (
    <section
      aria-busy="true"
      className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-8"
    >
      <p className="text-base">Loading your stats...</p>
    </section>
  );
}

export default function StatsPage() {
  return (
    <Suspense fallback={<StatsSkeleton />}>
      <StatsContent />
    </Suspense>
  );
}
