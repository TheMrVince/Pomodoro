"use client";

import { useEffect, useRef, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import HatchScene from "@/components/HatchScene";
import {
  DEFAULT_SESSIONS_NEEDED,
  MAX_CATEGORIES_PER_SESSION,
  MIN_CATEGORIES_PER_SESSION,
  type ActiveSession,
  type Category,
  type EggSnapshot,
} from "@/lib/game";
import {
  startSession,
  completeSession,
  abandonSession,
  type HatchedCreature,
} from "@/app/actions/sessions";

// Only used to show the clock before a session starts. The real duration
// always comes from the server when a session begins.
const DEFAULT_DURATION_MS = 30 * 60 * 1000;

const RING_RADIUS = 148;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

type Status = "idle" | "running" | "done";

function formatTime(ms: number) {
  const totalSeconds = Math.max(0, Math.ceil(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

export default function Timer({
  initialEgg,
  initialSession,
  categories,
}: {
  initialEgg: EggSnapshot;
  initialSession: ActiveSession | null;
  categories: Category[];
}) {
  // The server tells us how warm the egg is when the page loads. After that,
  // this state is updated whenever a session completes.
  const [currentEgg, setCurrentEgg] = useState(initialEgg);

  // If the server found a session still in progress, start from it:
  // still counting down, or (if the time ran out while the user was away)
  // already "done", which makes the effect below report it to the server.
  const [task, setTask] = useState(initialSession?.task ?? "");
  // The ids of the categories ticked in the picker.
  const [categoryIds, setCategoryIds] = useState<string[]>(
    initialSession?.categoryIds ?? [],
  );
  const [status, setStatus] = useState<Status>(
    initialSession
      ? initialSession.remainingMs > 0
        ? "running"
        : "done"
      : "idle",
  );
  const [endsAt, setEndsAt] = useState<number | null>(null);
  const [durationMs, setDurationMs] = useState(
    initialSession ? initialSession.durationSeconds * 1000 : DEFAULT_DURATION_MS,
  );
  const [remaining, setRemaining] = useState(
    initialSession
      ? Math.max(initialSession.remainingMs, 0)
      : DEFAULT_DURATION_MS,
  );
  const [sessionId, setSessionId] = useState<string | null>(
    initialSession?.id ?? null,
  );
  // True only until the user starts or gives up something new.
  const [resumed, setResumed] = useState(initialSession !== null);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [eggProgress, setEggProgress] = useState<{
    progress: number;
    needed: number;
    hatched: HatchedCreature | null;
  } | null>(null);
  // True while the hatching animation is on screen.
  const [showHatchScene, setShowHatchScene] = useState(false);
  // Remembers which session we already sent to the server, so it is only
  // ever sent once (React can run effects twice while developing).
  const submittedRef = useRef<string | null>(null);
  const reduceMotion = useReducedMotion();

  // A resumed session arrives as "time remaining". Once the page is in the
  // browser, turn that into an end timestamp using this device's clock.
  // (Date.now() is read here, not while rendering, so the server and the
  // browser always render the same thing.) This runs once, on arrival.
  useEffect(() => {
    if (initialSession && initialSession.remainingMs > 0) {
      setEndsAt(Date.now() + initialSession.remainingMs);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The countdown is computed from a fixed end timestamp, never by counting
  // ticks, so it stays accurate even when the browser throttles a background tab.
  useEffect(() => {
    if (status !== "running" || endsAt === null) return;

    const tick = () => {
      const left = endsAt - Date.now();
      if (left <= 0) {
        setRemaining(0);
        setStatus("done");
      } else {
        setRemaining(left);
      }
    };

    const id = setInterval(tick, 250);
    return () => clearInterval(id);
  }, [status, endsAt]);

  useEffect(() => {
    document.title =
      status === "running" ? `${formatTime(remaining)} - Hatch` : "Hatch";
  }, [status, remaining]);

  // When the countdown reaches zero, tell the server. The server checks the
  // real elapsed time and decides whether the session counts.
  useEffect(() => {
    if (status !== "done" || !sessionId) return;
    if (submittedRef.current === sessionId) return;
    submittedRef.current = sessionId;

    completeSession(sessionId).then((result) => {
      if (result.ok) {
        setEggProgress({
          progress: result.progress,
          needed: result.sessionsNeeded,
          hatched: result.hatched,
        });
        if (result.hatched) setShowHatchScene(true);
        // After a hatch, the next session will start a brand new egg.
        setCurrentEgg(
          result.hatched
            ? { progress: 0, needed: DEFAULT_SESSIONS_NEEDED }
            : { progress: result.progress, needed: result.sessionsNeeded },
        );
      } else {
        setError(result.error);
      }
    });
  }, [status, sessionId]);

  // Starting is now a conversation with the server: we ask it to begin a
  // session, and it tells us how long the session lasts.
  // Tick or untick one category. At the maximum, further ticks are ignored
  // (the unticked boxes are also disabled below).
  function toggleCategory(id: string) {
    setCategoryIds((current) =>
      current.includes(id)
        ? current.filter((c) => c !== id)
        : current.length < MAX_CATEGORIES_PER_SESSION
          ? [...current, id]
          : current,
    );
  }

  // Group the flat list into { "Academics": [Math, ...], ... }. Map keeps the
  // order the server sent (already sorted by sort_order).
  const categoryGroups = new Map<string, Category[]>();
  for (const category of categories) {
    const list = categoryGroups.get(category.group_name) ?? [];
    list.push(category);
    categoryGroups.set(category.group_name, list);
  }

  async function start() {
    if (categoryIds.length < MIN_CATEGORIES_PER_SESSION) {
      setError("Pick at least one category.");
      return;
    }

    setStarting(true);
    setError(null);
    setEggProgress(null);
    setResumed(false);

    const result = await startSession(task, categoryIds);
    setStarting(false);

    if (!result.ok) {
      setError(result.error);
      return;
    }

    const ms = result.durationSeconds * 1000;
    setSessionId(result.sessionId);
    setDurationMs(ms);
    setEndsAt(Date.now() + ms);
    setRemaining(ms);
    setStatus("running");
  }

  function giveUp() {
    // Tell the server, so a refresh does not bring this session back. We do
    // not wait for the answer: the screen resets right away. If the request
    // fails, the next Start tidies up the old session anyway.
    if (sessionId) {
      abandonSession(sessionId).catch(() => {});
    }

    setStatus("idle");
    setEndsAt(null);
    setRemaining(durationMs);
    setSessionId(null);
    setResumed(false);
  }

  const progress = status === "done" ? 1 : 1 - remaining / durationMs;

  const wobble =
    reduceMotion || status === "idle"
      ? { animate: { rotate: 0 }, transition: { duration: 0.3 } }
      : status === "running"
        ? {
            animate: { rotate: [0, -2.5, 2.5, 0] },
            transition: {
              duration: 3.2,
              repeat: Infinity,
              ease: "easeInOut" as const,
            },
          }
        : {
            animate: { rotate: [0, -8, 8, -8, 8, 0] },
            transition: {
              duration: 1.2,
              repeat: Infinity,
              repeatDelay: 1,
              ease: "easeInOut" as const,
            },
          };

  // Never show more filled dots than the egg has.
  const shownProgress = Math.min(currentEgg.progress, currentEgg.needed);

  // Derived from other state, so there is no separate "saving" value to keep in sync.
  const saving = status === "done" && !eggProgress && !error;

  const message =
    status === "idle"
      ? "Name a task, then start a 30-minute session to warm your egg."
      : status === "running"
        ? resumed
          ? "Welcome back. Your session is still going."
          : "Your egg is warming. Stay with your task."
        : saving
          ? "Saving your session..."
          : eggProgress
            ? eggProgress.hatched
              ? "Your egg hatched!"
              : `Session saved. Your egg has warmed ${eggProgress.progress} of ${eggProgress.needed} sessions.`
            : "Your timer finished.";

  return (
    // Phones: one column, the page may scroll. Wider screens (md and up): two
    // columns that fill exactly the space under the 3.5rem header, so the
    // page itself never scrolls (the category list scrolls inside its box).
    <section className="mx-auto flex min-h-[calc(100vh-3.5rem)] w-full max-w-md flex-col items-center justify-center gap-6 px-6 py-10 md:h-[calc(100dvh-3.5rem)] md:min-h-0 md:max-w-4xl md:flex-row md:gap-12 md:overflow-hidden md:py-4">
      {/* LEFT: title, egg, clock, progress, status */}
      <div className="flex w-full flex-col items-center gap-4 md:flex-1">
      <h1
        className="text-2xl font-medium tracking-wide"
        style={{ fontFamily: "var(--font-fredoka)" }}
      >
        Hatch
      </h1>

      <div className="relative w-full max-w-[320px] md:max-w-[min(320px,38dvh)]">
        <svg
          viewBox="0 0 320 320"
          className="h-auto w-full"
          role="img"
          aria-label={`Egg with a progress ring, ${Math.round(progress * 100)} percent complete`}
        >
          <circle
            cx="160"
            cy="160"
            r={RING_RADIUS}
            fill="none"
            stroke="#CFDCC9"
            strokeWidth="8"
          />
          <circle
            cx="160"
            cy="160"
            r={RING_RADIUS}
            fill="none"
            stroke="#6E4A86"
            strokeWidth="8"
            strokeLinecap="round"
            strokeDasharray={RING_CIRCUMFERENCE}
            strokeDashoffset={RING_CIRCUMFERENCE * (1 - progress)}
            transform="rotate(-90 160 160)"
            style={{ transition: "stroke-dashoffset 0.25s linear" }}
          />

          <motion.g style={{ originX: 0.5, originY: 1 }} {...wobble}>
            <path
              d="M160 60 C112 60 80 140 80 190 C80 240 115 270 160 270 C205 270 240 240 240 190 C240 140 208 60 160 60 Z"
              fill="#FBEBCB"
              stroke="#25332B"
              strokeWidth="3"
              strokeLinejoin="round"
            />
            <g fill="#D9A5B3">
              <circle cx="130" cy="205" r="4" />
              <circle cx="186" cy="218" r="5" />
              <circle cx="156" cy="244" r="3.5" />
              <circle cx="205" cy="176" r="3.5" />
              <circle cx="118" cy="165" r="3" />
              <circle cx="172" cy="100" r="3" />
            </g>
            <g
              fill="none"
              stroke="#25332B"
              strokeWidth="3"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path
                d="M130 112 L145 132 L135 150 L152 168"
                opacity={progress > 0.5 ? 1 : 0}
              />
              <path
                d="M192 122 L180 142 L196 160"
                opacity={progress > 0.8 ? 1 : 0}
              />
            </g>
          </motion.g>
        </svg>
      </div>

      <p
        role="timer"
        aria-live="off"
        className="text-6xl font-medium tabular-nums"
        style={{ fontFamily: "var(--font-fredoka)" }}
      >
        {formatTime(remaining)}
      </p>

      <div className="flex flex-col items-center gap-2">
        <ul aria-hidden="true" className="flex gap-2">
          {Array.from({ length: currentEgg.needed }, (_, i) => (
            <li
              key={i}
              className={`h-3.5 w-3.5 rounded-full border-2 border-[#6E4A86] transition-colors duration-500 ${
                i < shownProgress ? "bg-[#6E4A86]" : "bg-transparent"
              } ${
                status === "running" && i === shownProgress
                  ? "animate-pulse motion-reduce:animate-none"
                  : ""
              }`}
            />
          ))}
        </ul>
        <p className="text-sm">
          Egg progress: {shownProgress} of {currentEgg.needed} sessions
        </p>
      </div>

      <p aria-live="polite" className="max-w-xs text-center text-base">
        {message}
      </p>

      {eggProgress?.hatched && (
        <div className="w-full max-w-xs rounded-2xl border-2 border-[#6E4A86] bg-white/70 px-5 py-4 text-center">
          <p className="text-sm font-semibold uppercase tracking-wide text-[#6E4A86]">
            {eggProgress.hatched.rarity}
          </p>
          <p
            className="text-2xl font-medium"
            style={{ fontFamily: "var(--font-fredoka)" }}
          >
            {eggProgress.hatched.name}
          </p>
          {eggProgress.hatched.description && (
            <p className="mt-1 text-sm">{eggProgress.hatched.description}</p>
          )}
        </div>
      )}

      </div>

      {/* RIGHT: task, categories, start button */}
      <div className="flex min-h-0 w-full max-w-xs flex-col items-center gap-4 md:max-h-full md:flex-1">
        <div className="w-full">
          <label htmlFor="task" className="mb-1 block text-sm font-semibold">
            Task
          </label>
          <input
            id="task"
            type="text"
            value={task}
            onChange={(e) => setTask(e.target.value)}
            disabled={status === "running"}
            placeholder="Write the project report"
            className="w-full rounded-xl border-2 border-[#CFDCC9] bg-white/70 px-4 py-2.5 text-base outline-none transition placeholder:text-[#25332B]/40 focus-visible:border-[#6E4A86] disabled:opacity-60"
          />
        </div>

        <fieldset
          disabled={status === "running"}
          className="flex min-h-0 w-full min-w-0 flex-col disabled:opacity-60"
        >
          <legend className="mb-1 text-sm font-semibold">
            Categories{" "}
            <span className="font-normal">
              (pick 1 to {MAX_CATEGORIES_PER_SESSION})
            </span>
          </legend>
          <div className="flex max-h-56 min-h-0 flex-col gap-3 overflow-y-auto md:max-h-none rounded-xl border-2 border-[#CFDCC9] bg-white/70 p-3">
            {[...categoryGroups].map(([groupName, items]) => (
              <div key={groupName}>
                <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-[#6E4A86]">
                  {groupName}
                </p>
                <div className="flex flex-wrap gap-2">
                  {items.map((category) => {
                    const checked = categoryIds.includes(category.id);
                    const atLimit =
                      !checked &&
                      categoryIds.length >= MAX_CATEGORIES_PER_SESSION;
                    return (
                      <label
                        key={category.id}
                        className={`cursor-pointer rounded-full border-2 px-3 py-1 text-sm transition has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-[#6E4A86] ${
                          checked
                            ? "border-[#6E4A86] bg-[#6E4A86] text-white"
                            : "border-[#CFDCC9] bg-white"
                        } ${atLimit ? "opacity-40" : ""}`}
                      >
                        <input
                          type="checkbox"
                          className="sr-only"
                          checked={checked}
                          disabled={atLimit}
                          onChange={() => toggleCategory(category.id)}
                        />
                        {category.name}
                      </label>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </fieldset>

        {error && (
          <p role="alert" className="text-sm font-semibold text-[#9B2C2C]">
            {error}
          </p>
        )}

        {status === "running" ? (
          <button
            type="button"
            onClick={giveUp}
            className="rounded-full px-4 py-2 text-base font-semibold underline underline-offset-4 outline-none hover:text-[#6E4A86] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#6E4A86]"
          >
            Give up
          </button>
        ) : (
          <button
            type="button"
            onClick={start}
            disabled={starting}
            className="rounded-full bg-[#6E4A86] px-8 py-3 text-lg font-semibold text-white outline-none transition hover:bg-[#59396D] active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#6E4A86] disabled:opacity-60"
          >
            {starting
              ? "Starting..."
              : status === "done"
                ? "Start another session"
                : "Start session"}
          </button>
        )}
      </div>
      {showHatchScene && eggProgress?.hatched && (
        <HatchScene
          creature={eggProgress.hatched}
          onDone={() => setShowHatchScene(false)}
        />
      )}
    </section>
  );
}