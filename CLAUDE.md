# Pomodoro Hatch

A gamified focus timer. The user starts a 30-minute focus session (optionally naming a task). Each completed
session warms their egg; after 5 completed sessions the egg hatches into a random creature that goes into a
collection with four rarities. Abandoning a session earns nothing. The point is to reward real, uninterrupted
focus, so the **server** decides what counts, never the browser.

The app lives in `pomodoro-hatch/` (the repo root only holds a stub `README.md`). Run all commands from there.

@pomodoro-hatch/AGENTS.md

## Stack

- **Next.js 16.4.1** (App Router, Turbopack) with **React 19**, TypeScript, **Tailwind CSS 4**, **framer-motion** (hatch animation).
- **Supabase**: Postgres, email/password auth, Row Level Security. Clients: `@supabase/ssr` and `@supabase/supabase-js`.
- `next.config.ts` turns on `cacheComponents` and `partialPrefetching`, so anything that reads cookies or the
  database at request time must sit under `<Suspense>` (see `app/(app)/layout.tsx` and the pages).
- **This Next.js has breaking changes** (see AGENTS.md). Read `node_modules/next/dist/docs/` before changing Next-specific code.
  Example: `proxy.ts` replaces what older versions call `middleware.ts`.

## Commands (run in `pomodoro-hatch/`)

```bash
npm run dev     # dev server on http://localhost:3000
npm run build
npm run lint
```

There is no test suite yet. Verification so far is by hand in the browser.

### Environment (`.env.local`, git-ignored, never commit or print values)

| Variable | Used by | Notes |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | all clients | |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | browser, server user client, proxy | safe to expose |
| `SUPABASE_SECRET_KEY` | `lib/supabase/admin.ts` only | bypasses RLS; no `NEXT_PUBLIC_` prefix on purpose |
| `SESSION_DURATION_SECONDS` | `app/actions/sessions.ts` | optional; set to e.g. `10` to test quickly, remove afterwards. Default 1800 |

## Architecture

```
Browser (components/Timer.tsx, client)
   |  Server Actions: startSession / completeSession / abandonSession
   v
Next.js server  (app/actions/sessions.ts, app/(auth)/actions.ts)
   |  1. verify user with user client (getClaims)
   |  2. validate the rule (time elapsed, ownership, status)
   |  3. write with admin client
   v
Supabase Postgres  (RLS on every table; hatch_egg() RPC)
```

- `proxy.ts` -> `lib/supabase/proxy.ts#updateSession`: runs on every non-static request, refreshes the auth token
  cookies, redirects logged-out users to `/login` and logged-in users away from `/login` and `/signup`.
  Public prefixes: `/login`, `/signup`, `/auth`.
- Route groups: `app/(auth)/` (login, signup, auth server actions) and `app/(app)/` (timer at `/`, `/collection`,
  shared layout with `NavBar`). `app/auth/callback/route.ts` exchanges the email-confirmation code for a session.
- Server components fetch data and pass it to client components as props (`TimerWithEgg` in `app/(app)/page.tsx`
  feeds `Timer` the egg snapshot and any in-progress session).
- `lib/game.ts` holds types and constants shared by server and client (no server-only or browser-only code).

### Three Supabase clients, and when to use each

| File | Key | Use for |
|---|---|---|
| `lib/supabase/server.ts` | publishable, user's cookies | reading data in server components; identifying the user. RLS applies. |
| `lib/supabase/client.ts` | publishable | client components (not used yet) |
| `lib/supabase/admin.ts` | **secret** (`server-only`) | writes. RLS is skipped, so **always verify the user first** and set `user_id` yourself. |

## Data model (`supabase/migrations/`)

- `species`: shared lookup of creatures (`name`, `rarity` in common/uncommon/rare/legendary, `description`). Seeded with 6 placeholders.
- `eggs`: one row per egg. `sessions_needed` defaults to 5; `hatched_at` null means active. A partial unique index
  (`one_active_egg_per_user`) allows at most one active egg per user.
- `focus_sessions`: `status` running/completed/abandoned, `duration_seconds`, `started_at` (database clock), `completed_at`, `egg_id`, `task`.
- `creatures`: one row per hatched creature (`user_id`, `species_id`, `egg_id`).
- RLS: users may **select** their own rows only (species readable by all logged-in users). There are deliberately
  **no insert/update/delete policies**, so all writes go through server code using the admin client.
- `hatch_egg(p_egg_id, p_user_id, p_species_id)` (`0002`): one transaction that marks the egg hatched and inserts
  the creature. Execute is granted to `service_role` only. It raises `egg_not_available` if the egg was already hatched.

Migrations are plain SQL files, applied by hand (Supabase dashboard or CLI). Add new numbered files; do not edit applied ones.

## Session lifecycle and anti-cheat rules

These are the decisions most worth keeping intact:

1. **`startSession`**: authenticates, marks any older `running` session as `abandoned` (only one at a time),
   finds or creates the active egg, inserts the session. The browser sends only the task text (trimmed, max 100 chars).
   It never sends a start time or duration. The server returns `durationSeconds`.
2. **`completeSession`**: loads the session only if it belongs to the caller and is `running`; requires
   `elapsed >= duration - GRACE_MS` (5 s, covers network and clock skew) measured against the database's `started_at`;
   flips to `completed` with `.eq("status","running")` so concurrent calls cannot double count.
3. **Progress is never stored.** It is a count of `completed` sessions for the egg, so it cannot drift.
4. **Hatching**: when progress reaches `sessions_needed`, the server rolls rarity by weight
   (common 60, uncommon 25, rare 12, legendary 3), picks a species of that rarity (falls back to any), and calls `hatch_egg`.
   If hatching fails, the session is still saved and the hatch retries after the next completed session.
5. **`abandonSession`** and **`logout`** mark the running session abandoned, so a refresh does not resurrect it.
6. **Refresh resume**: the server sends the time *remaining* (not a start time) so a wrong client clock cannot matter.
7. Server Actions are public endpoints: validate input types, and scope every query by `user_id`.

## Conventions

- Code comments are written in plain language for a learner. Keep that style and define jargon when adding code.
- Game numbers live in one place: rarity weights and duration in `app/actions/sessions.ts`, egg size default in
  `lib/game.ts` (the database column default of 5 must match `DEFAULT_SESSIONS_NEEDED`).
- Colors are inline Tailwind arbitrary values (greens such as `#E9F0E4`, `#25332B`); rarity colors are in `collection/page.tsx`.
- `components/CreatureArt.tsx` draws placeholder SVG creatures from name and rarity; real art can replace it without touching other files.
- Use `@/` imports (project root alias).

## Status and ideas

Built: auth, timer with resume, session start/complete/abandon, egg progress, hatching with animation, collection page.
Not built or known gaps: no tests; no reminder or break timer; the browser Supabase client is unused; species are placeholders;
no rate limiting on Server Actions; deployment prep was started ("prepared for deployment" commit) but hosting is not documented.
