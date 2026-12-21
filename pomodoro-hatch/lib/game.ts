// Shared game values. This is plain TypeScript with no server-only or
// browser-only code, so server files and client components can both use it.

// How many sessions a new egg needs. The eggs table in the database has the
// same default (sessions_needed default 5). The database is the real source
// for existing eggs; this constant is only used to show a sensible number
// when no egg exists yet, or right after one has hatched.
export const DEFAULT_SESSIONS_NEEDED = 5;

// Every session needs at least 1 category and at most this many. The server
// enforces both; the picker in the browser only mirrors them for convenience.
export const MIN_CATEGORIES_PER_SESSION = 1;
export const MAX_CATEGORIES_PER_SESSION = 3;

// One row of the categories table (what a session can be about).
export type Category = {
  id: string;
  name: string;
  group_name: string;
};

// Limits for the side panels. The server enforces them; the database has
// matching checks (notes up to 5000 characters, to-do text 1 to 200).
export const MAX_NOTES_LENGTH = 5000;
export const MAX_TODOS = 50;
export const MAX_TODO_LENGTH = 200;

// One item on the to-do checklist.
export type Todo = {
  id: string;
  text: string;
  done: boolean;
};

// A finished (or recent) session, as the stats panel needs it. Times are ISO
// text so the whole thing can be passed from server to browser.
export type SessionSummary = {
  id: string;
  task: string | null;
  status: string;
  startedAt: string;
  durationSeconds: number;
  categories: { id: string; name: string }[];
};

// The after-session questions are answered on a 1 to 10 scale. The server
// checks this range, and the database enforces it too (migration 0005).
export const RATING_MIN = 1;
export const RATING_MAX = 10;

// One FINISHED session, as the stats page needs it. Times are ISO text so the
// whole thing can travel from the server to the browser. "group" is the
// bigger bucket a category belongs to (Academics, Exercise & wellness, ...).
export type StatsSession = {
  id: string;
  startedAt: string;
  durationSeconds: number;
  categories: { id: string; name: string; group: string }[];
};

// The creature the user hatched most recently (shown on the stats page).
export type LastCreature = {
  name: string;
  rarity: string;
  hatchedAt: string; // ISO text, formatted in the browser's time zone
};

// A snapshot of how warm the current egg is.
export type EggSnapshot = {
  progress: number; // completed sessions so far
  needed: number; // sessions required to hatch
};

// A focus session that is already in progress when the page loads (for
// example, after a refresh). We send the time REMAINING, not a start time:
// the user's clock can be wrong, but a length of time is the same everywhere.
export type ActiveSession = {
  id: string;
  task: string;
  categoryIds: string[]; // what the running session was filed under
  remainingMs: number; // zero or negative means the time ran out while away
  durationSeconds: number;
};