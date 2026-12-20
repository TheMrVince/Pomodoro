"use client";

import { useEffect, useState } from "react";
import CreatureArt from "@/components/CreatureArt";
import type { LastCreature, StatsSession } from "@/lib/game";

// The server cannot know the visitor's time zone, so everything that depends
// on "which day is it" is worked out HERE, in the browser, after the page has
// arrived. Example: a session Hannah starts at 11:30 pm in Lima belongs to
// HER Tuesday, even though it is already Wednesday in Tokyo (Vince's city).

const RANGES = [7, 30, 90] as const;
type Range = (typeof RANGES)[number];
type Mode = "groups" | "categories";

const HEATMAP_WEEKS = 26;

// Text colors for each rarity (same as the collection page).
const RARITY_COLORS: Record<string, string> = {
  common: "#4F6B55",
  uncommon: "#2F6F85",
  rare: "#6E4A86",
  legendary: "#8A6414",
};

// The category chart shows only the biggest rows, so the page never needs a
// scrollbar to fit them.
const MAX_CATEGORY_ROWS = 5;

// Calendar colors, from "no focus" to "lots". The last one is the app's plum.
const CELL_COLORS = ["#E9F0E4", "#D9C8E6", "#B795D0", "#8F63AF", "#6E4A86"];

const CARD = "rounded-2xl border-2 border-[#CFDCC9] bg-white/70 p-4";
const HEADING = "text-lg font-medium";

// Segmented-button look, matching the category chips on the timer page.
const CHIP_ON = "border-[#6E4A86] bg-[#6E4A86] text-white";
const CHIP_OFF = "border-[#CFDCC9] bg-white hover:border-[#6E4A86]";
const CHIP_BASE =
  "rounded-full border-2 px-3 py-1 text-sm font-semibold outline-none transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#6E4A86]";

// ---------------------------------------------------------------------
// Small date helpers (all in the visitor's own time zone)
// ---------------------------------------------------------------------

// "2026-12-19": a text key for one calendar day, used to group sessions.
function dateKey(d: Date) {
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${month}-${day}`;
}

function startOfDay(d: Date) {
  const copy = new Date(d);
  copy.setHours(0, 0, 0, 0);
  return copy;
}

function addDays(d: Date, days: number) {
  const copy = new Date(d);
  copy.setDate(copy.getDate() + days);
  return copy;
}

function formatMinutes(totalMinutes: number) {
  if (totalMinutes > 0 && totalMinutes < 1) return "under 1 min";
  const rounded = Math.round(totalMinutes);
  const hours = Math.floor(rounded / 60);
  const minutes = rounded % 60;
  if (hours === 0) return `${minutes} min`;
  return minutes === 0 ? `${hours} h` : `${hours} h ${minutes} min`;
}

function formatDay(d: Date) {
  return d.toLocaleDateString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

// Minutes of finished focus for every calendar day, keyed by dateKey().
function minutesPerDay(sessions: StatsSession[]) {
  const map = new Map<string, number>();
  for (const s of sessions) {
    const key = dateKey(new Date(s.startedAt));
    map.set(key, (map.get(key) ?? 0) + s.durationSeconds / 60);
  }
  return map;
}

// ---------------------------------------------------------------------
// The page
// ---------------------------------------------------------------------
export default function StatsView({
  sessions,
  lastCreature,
  loadFailed,
}: {
  sessions: StatsSession[];
  lastCreature: LastCreature | null;
  loadFailed: boolean;
}) {
  // null until the page is in the browser, so the server and the browser
  // render the same thing first (no hydration mismatch).
  const [now, setNow] = useState<Date | null>(null);
  const [range, setRange] = useState<Range>(30);
  const [mode, setMode] = useState<Mode>("groups");

  useEffect(() => {
    setNow(new Date());
  }, []);

  return (
    // From "lg" (1024px) up the page is exactly as tall as the window under
    // the 3.5rem header, so it never needs a scrollbar. On smaller screens the
    // charts stack and the page may scroll.
    <section className="mx-auto flex w-full max-w-6xl flex-col gap-4 px-4 py-4 lg:h-[calc(100dvh-3.5rem)] lg:overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1
          className="text-4xl font-medium tracking-wide text-[#6E4A86]"
          style={{ fontFamily: "var(--font-fredoka)" }}
        >
          Stats
        </h1>

        {/* The range applies to the two bar charts on the left. The heatmap
            always shows the last 26 weeks. */}
        <div role="group" aria-label="Time range" className="flex gap-2">
          {RANGES.map((days) => (
            <button
              key={days}
              type="button"
              aria-pressed={range === days}
              onClick={() => setRange(days)}
              className={`${CHIP_BASE} ${range === days ? CHIP_ON : CHIP_OFF}`}
            >
              {days} days
            </button>
          ))}
        </div>
      </div>

      {loadFailed && (
        <p role="alert" className="text-sm font-semibold text-[#9B2C2C]">
          Could not load your sessions. Try refreshing the page.
        </p>
      )}

      {!now ? (
        <p className="text-base">Loading...</p>
      ) : sessions.length === 0 && !loadFailed ? (
        <div className={CARD}>
          <p className="text-base">
            Nothing here yet. Finish a focus session and your charts will fill
            in.
          </p>
        </div>
      ) : (
        <div className="grid min-h-0 flex-1 gap-4 lg:grid-cols-2">
          {/* LEFT: the two bar charts, one above the other */}
          <div className="flex min-h-0 flex-col gap-4">
            <DailyBars sessions={sessions} now={now} range={range} />
            <CategoryBars
              sessions={sessions}
              now={now}
              range={range}
              mode={mode}
              onModeChange={setMode}
            />
          </div>

          {/* RIGHT: the heatmap, and the last hatched creature below it */}
          <div className="flex min-h-0 flex-col gap-4">
            <Heatmap sessions={sessions} now={now} />
            <LastHatched creature={lastCreature} />
          </div>
        </div>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------
// Chart 1: focus time per day (bars)
// ---------------------------------------------------------------------
function DailyBars({
  sessions,
  now,
  range,
}: {
  sessions: StatsSession[];
  now: Date;
  range: Range;
}) {
  const today = startOfDay(now);
  const minutesByDay = minutesPerDay(sessions);

  // One entry per day in the range, oldest first, ending today.
  const days = Array.from({ length: range }, (_, i) =>
    addDays(today, i - (range - 1)),
  );
  const values = days.map((d) => minutesByDay.get(dateKey(d)) ?? 0);
  const total = values.reduce((sum, v) => sum + v, 0);
  const activeDays = values.filter((v) => v > 0).length;
  const maxValue = Math.max(...values, 1);

  // Which days get a label under the bars (all 7, or every few days).
  const labelStep = range === 7 ? 1 : range === 30 ? 5 : 15;

  return (
    <section className={CARD} aria-labelledby="daily-heading">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h2
          id="daily-heading"
          className={HEADING}
          style={{ fontFamily: "var(--font-fredoka)" }}
        >
          Focus time per day
        </h2>
        <p className="text-sm">
          {formatMinutes(total)} total · {activeDays} active{" "}
          {activeDays === 1 ? "day" : "days"}
        </p>
      </div>

      <div className="flex gap-3">
        {/* The scale: the tallest bar's value, and zero. */}
        <div
          aria-hidden="true"
          className="flex h-[clamp(5rem,16dvh,10rem)] flex-col justify-between text-right text-xs"
        >
          <span>{formatMinutes(maxValue)}</span>
          <span>0</span>
        </div>

        <div className="min-w-0 flex-1">
          {/* The chart's height follows the window height (within limits), so
              everything on the page fits without scrolling. */}
          <div
            role="img"
            aria-label={`Bar chart of focus minutes for each of the last ${range} days. Total ${formatMinutes(total)}.`}
            className="flex h-[clamp(5rem,16dvh,10rem)] items-end gap-px border-b-2 border-[#CFDCC9] sm:gap-0.5"
          >
            {days.map((d, i) => (
              <div
                key={dateKey(d)}
                title={`${formatDay(d)}: ${values[i] > 0 ? formatMinutes(values[i]) : "no focus"}`}
                className="flex h-full flex-1 items-end"
              >
                <div
                  className="w-full rounded-t bg-[#6E4A86]"
                  style={{
                    height: `${(values[i] / maxValue) * 100}%`,
                    // Keep a tiny day visible instead of vanishing.
                    minHeight: values[i] > 0 ? 3 : 0,
                  }}
                />
              </div>
            ))}
          </div>

          {/* Date labels. They are positioned on top of their bar, so this row
              has a fixed height of its own. */}
          <div
            aria-hidden="true"
            className="mt-1 flex h-4 gap-px text-xs sm:gap-0.5"
          >
            {days.map((d, i) => (
              <div key={dateKey(d)} className="relative flex-1">
                {i % labelStep === 0 && (
                  <span className="absolute left-1/2 -translate-x-1/2 whitespace-nowrap">
                    {range === 7
                      ? d.toLocaleDateString(undefined, { weekday: "short" })
                      : d.toLocaleDateString(undefined, {
                          month: "short",
                          day: "numeric",
                        })}
                  </span>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------
// Chart 2: time by category, or rolled up by group
// ---------------------------------------------------------------------
function CategoryBars({
  sessions,
  now,
  range,
  mode,
  onModeChange,
}: {
  sessions: StatsSession[];
  now: Date;
  range: Range;
  mode: Mode;
  onModeChange: (mode: Mode) => void;
}) {
  const rangeStart = addDays(startOfDay(now), -(range - 1));

  const minutesByName = new Map<string, number>();
  for (const s of sessions) {
    if (new Date(s.startedAt) < rangeStart) continue;
    const minutes = s.durationSeconds / 60;

    // In "groups" mode a session counts ONCE per group, even if it has two
    // categories in the same group (so Math + Science is one Academics session).
    // In "categories" mode it counts fully under each category it has, so the
    // bars can add up to more than your real total.
    const names =
      mode === "groups"
        ? [...new Set(s.categories.map((c) => c.group))]
        : s.categories.map((c) => c.name);

    for (const name of names) {
      minutesByName.set(name, (minutesByName.get(name) ?? 0) + minutes);
    }
  }

  const allRows = [...minutesByName.entries()].sort((a, b) => b[1] - a[1]);
  const rows = allRows.slice(0, MAX_CATEGORY_ROWS);
  const hiddenCount = allRows.length - rows.length;
  const maxValue = rows[0]?.[1] ?? 1;

  return (
    <section className={CARD} aria-labelledby="category-heading">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2
          id="category-heading"
          className={HEADING}
          style={{ fontFamily: "var(--font-fredoka)" }}
        >
          Time by {mode === "groups" ? "group" : "category"}
        </h2>

        <div role="group" aria-label="Group or category" className="flex gap-2">
          {(["groups", "categories"] as const).map((option) => (
            <button
              key={option}
              type="button"
              aria-pressed={mode === option}
              onClick={() => onModeChange(option)}
              className={`${CHIP_BASE} ${mode === option ? CHIP_ON : CHIP_OFF}`}
            >
              {option === "groups" ? "Groups" : "Categories"}
            </button>
          ))}
        </div>
      </div>

      {rows.length === 0 ? (
        <p className="text-sm">No finished sessions in this range.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {rows.map(([name, minutes]) => (
            <li key={name}>
              <div className="flex justify-between text-sm">
                <span>{name}</span>
                <span className="tabular-nums">{formatMinutes(minutes)}</span>
              </div>
              <div
                aria-hidden="true"
                className="mt-0.5 h-2.5 rounded-full bg-[#E9F0E4]"
              >
                <div
                  className="h-2.5 rounded-full bg-[#6E4A86]"
                  style={{ width: `${(minutes / maxValue) * 100}%` }}
                />
              </div>
            </li>
          ))}
        </ul>
      )}

      {(hiddenCount > 0 || (mode === "categories" && rows.length > 0)) && (
        <p className="mt-2 text-xs">
          {hiddenCount > 0 && `Top ${MAX_CATEGORY_ROWS} shown (${hiddenCount} more). `}
          {mode === "categories" &&
            "A session with two categories counts fully under both."}
        </p>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------
// Chart 3: GitHub-style heatmap (26 weeks, one square per day)
// ---------------------------------------------------------------------
function Heatmap({
  sessions,
  now,
}: {
  sessions: StatsSession[];
  now: Date;
}) {
  const today = startOfDay(now);
  const minutesByDay = minutesPerDay(sessions);

  // 26 columns (weeks) by 7 rows (Sunday to Saturday). The grid ends on the
  // Saturday of the current week, so today sits in the last column.
  const endOfGrid = addDays(today, 6 - today.getDay());
  const startOfGrid = addDays(endOfGrid, -(HEATMAP_WEEKS * 7 - 1));

  const cells: { date: Date; minutes: number; future: boolean }[] = [];
  let maxMinutes = 0;
  let activeDays = 0;
  for (let i = 0; i < HEATMAP_WEEKS * 7; i++) {
    const date = addDays(startOfGrid, i);
    const future = date > today;
    const minutes = future ? 0 : (minutesByDay.get(dateKey(date)) ?? 0);
    if (minutes > 0) activeDays += 1;
    maxMinutes = Math.max(maxMinutes, minutes);
    cells.push({ date, minutes, future });
  }

  // 0 = no focus, 1 to 4 = from a little to close to YOUR busiest day.
  function level(minutes: number) {
    if (minutes <= 0) return 0;
    const ratio = minutes / maxMinutes;
    return ratio <= 0.25 ? 1 : ratio <= 0.5 ? 2 : ratio <= 0.75 ? 3 : 4;
  }

  // A month name above the first week that contains the 1st of a month.
  const monthLabels: (string | null)[] = Array.from(
    { length: HEATMAP_WEEKS },
    (_, week) => {
      for (let d = 0; d < 7; d++) {
        const date = addDays(startOfGrid, week * 7 + d);
        if (date.getDate() === 1) {
          return date.toLocaleDateString(undefined, { month: "short" });
        }
      }
      return null;
    },
  );

  return (
    <section className={CARD} aria-labelledby="heatmap-heading">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h2
          id="heatmap-heading"
          className={HEADING}
          style={{ fontFamily: "var(--font-fredoka)" }}
        >
          Focus calendar
          <span className="ml-2 text-sm font-normal">last 26 weeks</span>
        </h2>
        <p className="text-sm">
          {activeDays} active {activeDays === 1 ? "day" : "days"}
        </p>
      </div>

      {/* The squares are sized in "fr" units, so the 26 weeks always fit the
          card's width (no sideways scrollbar), staying square. */}
      <div
        role="img"
        aria-label={`Calendar of the last 26 weeks. You focused on ${activeDays} days.`}
        className="flex gap-2"
      >
        <div className="grid grid-rows-7 gap-[3px] pt-[1.125rem] text-[10px]">
          {["", "Mon", "", "Wed", "", "Fri", ""].map((label, i) => (
            <span key={i} className="flex items-center justify-end">
              {label}
            </span>
          ))}
        </div>

        <div className="min-w-0 flex-1">
          <div
            className="mb-1 grid h-3.5 gap-[3px] text-[10px] leading-[0.875rem]"
            style={{ gridTemplateColumns: `repeat(${HEATMAP_WEEKS}, 1fr)` }}
          >
            {monthLabels.map((label, week) => (
              <span key={week} className="overflow-visible whitespace-nowrap">
                {label}
              </span>
            ))}
          </div>

          {/* grid-flow-col with 7 rows fills one week (column) at a time. */}
          <div
            className="grid grid-flow-col grid-rows-7 gap-[3px]"
            style={{ gridTemplateColumns: `repeat(${HEATMAP_WEEKS}, 1fr)` }}
          >
            {cells.map(({ date, minutes, future }) => (
              <div
                key={dateKey(date)}
                title={
                  future
                    ? undefined
                    : `${formatDay(date)}: ${minutes > 0 ? formatMinutes(minutes) : "no focus"}`
                }
                className={`aspect-square rounded-sm ${future ? "opacity-0" : ""} ${
                  date.getTime() === today.getTime()
                    ? "ring-1 ring-[#25332B]"
                    : ""
                }`}
                style={{ backgroundColor: CELL_COLORS[level(minutes)] }}
              />
            ))}
          </div>
        </div>
      </div>

      <div
        aria-hidden="true"
        className="mt-2 flex items-center justify-end gap-1 text-xs"
      >
        Less
        {CELL_COLORS.map((color) => (
          <span
            key={color}
            className="h-3 w-3 rounded-sm border border-[#CFDCC9]"
            style={{ backgroundColor: color }}
          />
        ))}
        More
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------
// Last hatched creature: a picture, its name, and when it hatched
// ---------------------------------------------------------------------
function LastHatched({ creature }: { creature: LastCreature | null }) {
  const hatched = creature ? new Date(creature.hatchedAt) : null;

  return (
    <section
      className={`${CARD} flex min-h-0 flex-1 flex-col`}
      aria-labelledby="creature-heading"
    >
      <h2
        id="creature-heading"
        className={HEADING}
        style={{ fontFamily: "var(--font-fredoka)" }}
      >
        Last hatched
      </h2>

      {!creature || !hatched ? (
        <p className="mt-2 text-sm">
          No creature yet. Finish 5 sessions to hatch your first egg.
        </p>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-1 text-center">
          {/* The art scales with the window height so nothing scrolls. */}
          <div className="w-[clamp(5rem,20dvh,11rem)]">
            <CreatureArt name={creature.name} rarity={creature.rarity} />
          </div>
          <p
            className="text-xl font-medium"
            style={{ fontFamily: "var(--font-fredoka)" }}
          >
            {creature.name}
          </p>
          <p
            className="text-xs font-semibold capitalize"
            style={{ color: RARITY_COLORS[creature.rarity] ?? RARITY_COLORS.common }}
          >
            {creature.rarity}
          </p>
          <p className="text-sm">
            Hatched{" "}
            {hatched.toLocaleDateString(undefined, {
              weekday: "long",
              month: "long",
              day: "numeric",
              year: "numeric",
            })}{" "}
            at{" "}
            {hatched.toLocaleTimeString(undefined, {
              hour: "numeric",
              minute: "2-digit",
            })}
          </p>
        </div>
      )}
    </section>
  );
}
