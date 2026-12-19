
-- ---------------------------------------------------------------------
-- 1. categories: a shared lookup table of what a session can be about,
--    like "Math" or "Yoga". Not owned by any user (same idea as species).
--    group_name is the bigger bucket ("Academics"). sort_order only controls
--    the order they appear in the picker.
-- ---------------------------------------------------------------------
create table public.categories (
  id         uuid primary key default gen_random_uuid(),
  name       text not null unique,
  group_name text not null,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);


-- ---------------------------------------------------------------------
-- 2. session_categories: a "join table" linking sessions to categories.
--    One session can have several categories, and one category appears in
--    many sessions (a "many-to-many" relationship). Example: Hannah's
--    session "meal prep and budget" links to both Cooking and Budgeting.
--    The primary key (session_id, category_id) means the same pair cannot
--    be stored twice. Deleting a session deletes its links (cascade).
--    Deleting a category is blocked while sessions use it (restrict), so
--    old data never silently loses its meaning.
-- ---------------------------------------------------------------------
create table public.session_categories (
  session_id  uuid not null references public.focus_sessions (id) on delete cascade,
  category_id uuid not null references public.categories (id) on delete restrict,
  primary key (session_id, category_id)
);

-- The primary key already makes "categories of one session" fast. This
-- index makes the opposite question fast: "all sessions in Math".
create index session_categories_category_idx
  on public.session_categories (category_id);


-- ---------------------------------------------------------------------
-- Row Level Security: read-only, like the other tables. No write policies.
-- ---------------------------------------------------------------------
alter table public.categories         enable row level security;
alter table public.session_categories enable row level security;

create policy "categories readable by logged-in users"
  on public.categories for select
  to authenticated
  using (true);

-- A link row has no user_id, so we ask: does the session it points at
-- belong to the person asking?
create policy "users read own session categories"
  on public.session_categories for select
  to authenticated
  using (
    exists (
      select 1
        from public.focus_sessions s
       where s.id = session_id
         and s.user_id = (select auth.uid())
    )
  );

grant select on public.categories, public.session_categories
  to authenticated;

grant all on public.categories, public.session_categories
  to service_role;


-- ---------------------------------------------------------------------
-- Starting categories. "on conflict do nothing" makes this safe to run
-- twice. Add more later with another insert; no code change is needed.
-- ---------------------------------------------------------------------
insert into public.categories (name, group_name, sort_order) values
  ('Math',             'Academics',           10),
  ('Computer Science', 'Academics',           11),
  ('Science',          'Academics',           12),
  ('Languages',        'Academics',           13),
  ('Writing',          'Academics',           14),

  ('Cooking',          'Life skills',         20),
  ('Cleaning',         'Life skills',         21),
  ('Budgeting',        'Life skills',         22),
  ('Planning',         'Life skills',         23),

  ('Meditation',       'Exercise & wellness', 30),
  ('Yoga',             'Exercise & wellness', 31),
  ('Gym',              'Exercise & wellness', 32),
  ('Running',          'Exercise & wellness', 33),
  ('Stretching',       'Exercise & wellness', 34),

  ('Music',            'Creative',            40),
  ('Drawing',          'Creative',            41),
  ('Crafts',           'Creative',            42),

  ('Job tasks',        'Work & career',       50),
  ('Job hunting',      'Work & career',       51),
  ('Side projects',    'Work & career',       52),

  ('Reading',          'Other',               60),
  ('Reflection',       'Other',               61),
  ('Anything else',    'Other',               62)
on conflict (name) do nothing;


-- ---------------------------------------------------------------------
-- 3. start_focus_session: saves a session AND its categories as ONE
--    transaction (same idea as hatch_egg). Without this, a failure between
--    the two inserts could leave a session with no category, which breaks
--    the "at least one category" rule. If any category id does not exist,
--    the foreign key refuses it and everything is rolled back.
--    started_at is still stamped by the database default, not by us.
-- ---------------------------------------------------------------------
create or replace function public.start_focus_session(
  p_user_id      uuid,
  p_egg_id       uuid,
  p_task         text,
  p_duration     integer,
  p_category_ids uuid[]
)
returns uuid
language plpgsql
as $$
declare
  v_session_id uuid;
begin
  -- Backstop for the rule. Our server code checks this first, but the
  -- database should refuse a bad call too.
  if p_category_ids is null or cardinality(p_category_ids) = 0 then
    raise exception 'category_required';
  end if;

  insert into public.focus_sessions (user_id, egg_id, task, duration_seconds)
  values (p_user_id, p_egg_id, p_task, p_duration)
  returning id into v_session_id;

  -- "distinct" so a repeated id cannot break the primary key.
  insert into public.session_categories (session_id, category_id)
  select v_session_id, c
    from (select distinct unnest(p_category_ids) as c) as ids;

  return v_session_id;
end;
$$;

-- Like hatch_egg, this trusts the ids it is given, so browsers must not
-- be able to call it. Only the server (service_role) may.
revoke all on function public.start_focus_session(uuid, uuid, text, integer, uuid[])
  from public, anon, authenticated;

grant execute on function public.start_focus_session(uuid, uuid, text, integer, uuid[])
  to service_role;
