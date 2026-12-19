"use client";

import { useEffect, useState } from "react";
import type { SessionSummary } from "@/lib/game";

const CARD =
  "rounded-2xl border-2 border-[#CFDCC9] bg-white/70 p-4";
const HEADING = "mb-2 text-base font-medium";

function formatMinutes(totalMinutes: number) {
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours === 0) return `${minutes} min`;
  return minutes === 0 ? `${hours} h` : `${hours} h ${minutes} min`;
}

// The server cannot know the visitor's time zone, so "today" is worked out
// here in the browser from the list of sessions the server sent. Example:
// for Vince in Tokyo and Hannah in Lima, the same session can fall on
// different calendar days, and each of them should see THEIR own day.
export default function StatsPanel({
  sessions,
}: {
  sessions: SessionSummary[];
}) {
  // null until the page is in the browser, so the server and the browser
  // render the same thing first (no hydration mismatch).
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    setNow(new Date());
  }, [sessions]);

  const completed = sessions.filter((s) => s.status === "completed");

  let todayMinutes = 0;
  let todayCount = 0;
  const byCategory = new Map<string, number>();

  if (now) {
    const startOfToday = new Date(now);
    startOfToday.setHours(0, 0, 0, 0);
    const startOfWeek = new Date(startOfToday);
    startOfWeek.setDate(startOfWeek.getDate() - 6); // today + the 6 days before

    for (const s of completed) {
      const started = new Date(s.startedAt);
      const minutes = Math.round(s.durationSeconds / 60);

      if (started >= startOfToday) {
        todayMinutes += minutes;
        todayCount += 1;
      }
      if (started >= startOfWeek) {
        // A session with 2 categories counts fully under BOTH, so the bars
        // can add up to more than the weekly total.
        for (const c of s.categories) {
          byCategory.set(c.name, (byCategory.get(c.name) ?? 0) + minutes);
        }
      }
    }
  }

  const topCategories = [...byCategory.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5);
  const maxMinutes = topCategories[0]?.[1] ?? 1;

  return (
    <div className="flex flex-col gap-4">
      <section className={CARD} aria-labelledby="today-heading">
        <h2
          id="today-heading"
          className={HEADING}
          style={{ fontFamily: "var(--font-fredoka)" }}
        >
          Today&apos;s focus
        </h2>
        {now ? (
          <p className="text-2xl font-medium tabular-nums">
            {formatMinutes(todayMinutes)}
            <span className="ml-2 text-sm font-normal">
              {todayCount} {todayCount === 1 ? "session" : "sessions"}
            </span>
          </p>
        ) : (
          <p className="text-sm">Loading...</p>
        )}
      </section>

      <section className={CARD} aria-labelledby="category-heading">
        <h2
          id="category-heading"
          className={HEADING}
          style={{ fontFamily: "var(--font-fredoka)" }}
        >
          Time by category
          <span className="ml-2 text-xs font-normal">last 7 days</span>
        </h2>
        {topCategories.length === 0 ? (
          <p className="text-sm">
            {now ? "Finish a session to see this." : "Loading..."}
          </p>
        ) : (
          <ul className="flex flex-col gap-2">
            {topCategories.map(([name, minutes]) => (
              <li key={name}>
                <div className="flex justify-between text-sm">
                  <span>{name}</span>
                  <span className="tabular-nums">{formatMinutes(minutes)}</span>
                </div>
                <div
                  aria-hidden="true"
                  className="mt-1 h-2 rounded-full bg-[#E9F0E4]"
                >
                  <div
                    className="h-2 rounded-full bg-[#6E4A86]"
                    style={{ width: `${(minutes / maxMinutes) * 100}%` }}
                  />
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
