"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { motion, useReducedMotion } from "framer-motion";
import HatchScene from "@/components/HatchScene";
import ResultsForm from "@/components/ResultsForm";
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
import { prepareAudio } from "@/lib/sound";
import { useSound } from "@/components/SoundSettings";

// Breaks are kept entirely in the browser: nothing is saved, because there is
// nothing to protect (unlike a session, a break earns no reward). A short one
// follows a session; a longer one follows a hatch.
const BREAK_SECONDS = 5 * 60;
const LONG_BREAK_SECONDS = 15 * 60;

// Only used to show the clock before a session starts. The real duration
// always comes from the server when a session begins.
const DEFAULT_DURATION_MS = 30 * 60 * 1000;

const RING_RADIUS = 148;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

type Status = "idle" | "running" | "done" | "break";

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
  statsPanel,
  toolsPanel,
}: {
  initialEgg: EggSnapshot;
  initialSession: ActiveSession | null;
  categories: Category[];
  // Server-rendered panels passed in as props, so this client component can
  // place (and hide) them without owning their data. The stats hide while a
  // session runs; the tools (to-do, notes) always show.
  statsPanel: React.ReactNode;
  toolsPanel: React.ReactNode;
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
  // True from the moment a finished session is saved until the user answers
  // the after-session questions (or skips them).
  const [resultsOpen, setResultsOpen] = useState(false);
  // Remembers which session we already sent to the server, so it is only
  // ever sent once (React can run effects twice while developing).
  const submittedRef = useRef<string | null>(null);
  const reduceMotion = useReducedMotion();
  const router = useRouter();

  // The sound settings live in the NavBar's Settings window and are shared
  // through SoundProvider. The Timer only needs to play the chime.
  const { chime } = useSound();
  // The session length to go back to when a break ends.
  const sessionDurationRef = useRef(DEFAULT_DURATION_MS);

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
  // The same countdown drives both a session and a break.
  useEffect(() => {
    if ((status !== "running" && status !== "break") || endsAt === null) return;

    const tick = () => {
      const left = endsAt - Date.now();
      if (left <= 0) {
        chime();
        if (status === "running") {
          setRemaining(0);
          setStatus("done");
        } else {
          finishBreak();
        }
      } else {
        setRemaining(left);
      }
    };

    const id = setInterval(tick, 250);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, endsAt]);

  useEffect(() => {
    document.title =
      status === "running"
        ? `${formatTime(remaining)} - Hatch`
        : status === "break"
          ? `${formatTime(remaining)} - Break`
          : "Hatch";
  }, [status, remaining]);

  // When the countdown reaches zero, tell the server. The server checks the
  // real elapsed time and decides whether the session counts.
  useEffect(() => {
    if (status !== "done" || !sessionId) return;
    if (submittedRef.current === sessionId) return;
    submittedRef.current = sessionId;

    completeSession(sessionId).then((result) => {
      if (result.ok) {
        // Re-fetch the page's server data so the side panels (today's focus,
        // recent sessions) include the session that just finished.
        router.refresh();
        setEggProgress({
          progress: result.progress,
          needed: result.sessionsNeeded,
          hatched: result.hatched,
        });
        if (result.hatched) setShowHatchScene(true);
        setResultsOpen(true);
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

  // Begin a break. Nothing is sent to the server. A hatch earns the longer one.
  function startBreak() {
    prepareAudio();
    const ms =
      (eggProgress?.hatched ? LONG_BREAK_SECONDS : BREAK_SECONDS) * 1000;

    sessionDurationRef.current = durationMs; // remember it for afterwards
    setError(null);
    setDurationMs(ms);
    setEndsAt(Date.now() + ms);
    setRemaining(ms);
    setStatus("break");
  }

  // The break is over (it ran out, or the user skipped it): back to idle,
  // ready for the next session, with the clock showing a full session again.
  function finishBreak() {
    setStatus("idle");
    setEndsAt(null);
    setDurationMs(sessionDurationRef.current);
    setRemaining(sessionDurationRef.current);
    setSessionId(null);
    setEggProgress(null);
    setResultsOpen(false);
    setResumed(false);
  }

  async function start() {
    // Clicking Start is the moment the browser allows sound, so unlock it now,
    // before the await below (after an await it no longer counts as a click).
    prepareAudio();

    if (task.trim().length === 0) {
      setError("Name your task first.");
      return;
    }
    if (categoryIds.length < MIN_CATEGORIES_PER_SESSION) {
      setError("Pick at least one category.");
      return;
    }

    setStarting(true);
    setError(null);
    setEggProgress(null);
    setResultsOpen(false);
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

  // Show the task as the title only while the session runs (and only if it
  // has a name; sessions from before names were required may not).
  const showTaskTitle = status === "running" && task.trim().length > 0;

  // The results questions show only for a saved, finished session.
  const showResults = status === "done" && resultsOpen && sessionId !== null;

  const progress = status === "done" ? 1 : 1 - remaining / durationMs;

  // During a break the ring still fills, but the egg stays calm and uncracked:
  // the cracks and wobble belong to a session, not to resting.
  const crackProgress = status === "break" ? 0 : progress;

  const wobble =
    reduceMotion || status === "idle" || status === "break"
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
      ? ""
      : status === "break"
        ? "Break time. Stretch, sip some water, rest your eyes."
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
    // A grid with three areas. From "xl" (1280px) up: task and categories on
    // the left, the egg in the exact middle, stats, to-do and notes on the right.
    // The middle column has a fixed width and the side columns are equal
    // ("1fr"), so the egg stays centered however wide the window is, and the
    // section fills the space under the 3.5rem header (no page scrollbar).
    // Below xl the grid drops to 2 columns, then 1 on phones, and the page
    // may scroll. The "order-" classes only change the VISUAL order.
    <section className="mx-auto grid w-full max-w-[1500px] grid-cols-1 items-center gap-6 px-4 py-6 md:grid-cols-2 md:gap-x-12 xl:h-[calc(100dvh-3.5rem)] xl:grid-cols-[1fr_22rem_1fr] xl:gap-x-16 xl:gap-y-8 xl:overflow-hidden xl:py-4">
      {/* RIGHT: today's focus, time by category, to-do, notes (from the page) */}
      {/* While a session runs the stats step aside (hidden, not removed, so
          they keep their state). The to-do and notes stay centered in the
          column, with extra space between them. */}
      <aside
        aria-label="Your stats, to-do list and notes"
        className={`order-3 w-full max-w-xs justify-self-center md:col-span-2 xl:order-3 xl:col-span-1 xl:col-start-3 xl:row-start-1 xl:max-h-full xl:justify-self-start xl:overflow-y-auto ${showResults ? "hidden" : ""}`}
      >
        <div
          className={`flex flex-col ${status === "running" ? "gap-10" : "gap-4"}`}
        >
          <div className={status === "running" ? "hidden" : ""}>
            {statsPanel}
          </div>
          {toolsPanel}
        </div>
      </aside>

      {/* CENTER: title, egg, clock, progress, status */}
      <div className="order-1 flex w-full flex-col items-center gap-4 xl:order-2 xl:col-start-2 xl:row-start-1">
      {/* While running, the task name takes the title's place. Long names
          get a smaller size and wrap, so they never push the egg around. */}
      <h1
        className={`max-w-full break-words text-center font-medium tracking-wide text-[#6E4A86] ${
          showTaskTitle && task.trim().length > 24 ? "text-3xl" : "text-5xl"
        }`}
        style={{ fontFamily: "var(--font-fredoka)" }}
      >
        {showTaskTitle
          ? task.trim()
          : status === "break"
            ? "Break"
            : showResults
              ? "Results"
              : "Hatch"}
      </h1>

      {/* After a finished session the egg and clock step aside for the
          results questions. They come back once the user answers or skips. */}
      {showResults && sessionId && (
        <ResultsForm
          sessionId={sessionId}
          onDone={() => setResultsOpen(false)}
        />
      )}

      <div
        className={`relative w-full max-w-[320px] xl:max-w-[min(320px,34dvh)] ${showResults ? "hidden" : ""}`}
      >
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
                opacity={crackProgress > 0.5 ? 1 : 0}
              />
              <path
                d="M192 122 L180 142 L196 160"
                opacity={crackProgress > 0.8 ? 1 : 0}
              />
            </g>
          </motion.g>
        </svg>
      </div>

      <p
        role="timer"
        aria-live="off"
        className={`text-6xl font-medium tabular-nums ${showResults ? "hidden" : ""}`}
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

      {error && (
        <p role="alert" className="text-center text-sm font-semibold text-[#9B2C2C]">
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
      ) : status === "break" ? (
        <button
          type="button"
          onClick={finishBreak}
          className="rounded-full px-4 py-2 text-base font-semibold underline underline-offset-4 outline-none hover:text-[#6E4A86] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#6E4A86]"
        >
          Skip break
        </button>
      ) : showResults ? null : (
        <>
          <button
            type="button"
            onClick={start}
            disabled={starting}
            className="rounded-full bg-[#6E4A86] px-12 py-4 text-2xl font-semibold text-white outline-none transition hover:bg-[#59396D] active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#6E4A86] disabled:opacity-60"
          >
            {starting
              ? "Starting..."
              : status === "done"
                ? "Start another session"
                : "Start session"}
          </button>
          {/* Offered once the session has been saved. A hatch earns the
              longer break. */}
          {status === "done" && !saving && (
            <button
              type="button"
              onClick={startBreak}
              className="rounded-full border-2 border-[#6E4A86] px-6 py-2 text-base font-semibold text-[#6E4A86] outline-none transition hover:bg-[#6E4A86]/10 active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#6E4A86]"
            >
              Take a {eggProgress?.hatched ? 15 : 5}-minute break
            </button>
          )}
        </>
      )}

      </div>

      {/* LEFT: task and categories */}
      {/* Hidden while a session runs: the task name is shown as the title
          instead, and the categories are locked in anyway. Explicit column
          numbers (col-start) keep the egg centered even while this is hidden. */}
      <div
        className={`order-2 min-h-0 w-full max-w-xs flex-col items-center gap-4 justify-self-center xl:order-1 xl:col-start-1 xl:row-start-1 xl:max-h-full xl:justify-self-end ${
          status === "running" || showResults ? "hidden" : "flex"
        }`}
      >
        <div className="w-full">
          <label htmlFor="task" className="mb-1 block text-sm font-semibold">
            Task <span className="font-normal">(required)</span>
          </label>
          <input
            id="task"
            type="text"
            required
            aria-required="true"
            maxLength={100}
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
          {/* The legend names the group for screen readers. The visible row
              below repeats it so the Clear button can sit at the right. */}
          <legend className="sr-only">
            Categories (pick 1 to {MAX_CATEGORIES_PER_SESSION})
          </legend>
          <div className="mb-1 flex items-center justify-between">
            <span aria-hidden="true" className="text-sm font-semibold">
              Categories{" "}
              <span className="font-normal">
                (pick 1 to {MAX_CATEGORIES_PER_SESSION})
              </span>
            </span>
            <button
              type="button"
              onClick={() => setCategoryIds([])}
              className="rounded-full bg-[#6E4A86] px-3 py-1 text-xs font-semibold text-white outline-none transition hover:bg-[#59396D] active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#6E4A86] disabled:opacity-40"
            >
              Clear
            </button>
          </div>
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