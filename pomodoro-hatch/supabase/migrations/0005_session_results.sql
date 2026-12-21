-- 0005_session_results.sql
-- After a finished session the app asks two questions, each answered 1 to 10:
--   satisfaction: how satisfied were you with the session? (1 = not at all, 10 = very)
--   awakeness:    how awake did you feel? (1 = could fall asleep, 10 = wide awake)
--
-- Both columns are NULLABLE on purpose:
--   * sessions from before this migration have no answers,
--   * the user may skip the questions,
--   * a session that was given up is never asked.
-- The check constraints make the database itself refuse anything outside 1 to 10,
-- even if a bug in our code (or someone calling the endpoint directly) sent it.
--
-- No new policies or grants are needed: users already have SELECT on their own
-- focus_sessions rows (new columns included), and writes happen only through
-- server code (the admin client), exactly like every other write in this app.

alter table public.focus_sessions
  add column satisfaction smallint
    constraint focus_sessions_satisfaction_range check (satisfaction between 1 and 10),
  add column awakeness smallint
    constraint focus_sessions_awakeness_range check (awakeness between 1 and 10);
