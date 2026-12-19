
-- ---------------------------------------------------------------------
-- 1. notes: one quick-notes scratchpad per user.
--    user_id is the primary key, so a user can only ever have ONE row.
--    The server saves with an "upsert" (insert, or update if it exists).
--    The length check stops a huge paste from filling the database.
-- ---------------------------------------------------------------------
create table public.notes (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  content    text not null default '' check (char_length(content) <= 5000),
  updated_at timestamptz not null default now()
);


-- ---------------------------------------------------------------------
-- 2. todos: a simple checklist. Each row is one item owned by one user.
-- ---------------------------------------------------------------------
create table public.todos (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users (id) on delete cascade,
  text       text not null check (char_length(text) between 1 and 200),
  done       boolean not null default false,
  created_at timestamptz not null default now()
);

create index todos_user_created_idx
  on public.todos (user_id, created_at);


-- ---------------------------------------------------------------------
-- Row Level Security: read-only for logged-in users, own rows only.
-- No insert/update/delete policies: all writes come from server code.
-- ---------------------------------------------------------------------
alter table public.notes enable row level security;
alter table public.todos enable row level security;

create policy "users read own notes"
  on public.notes for select
  to authenticated
  using ((select auth.uid()) = user_id);

create policy "users read own todos"
  on public.todos for select
  to authenticated
  using ((select auth.uid()) = user_id);

grant select on public.notes, public.todos to authenticated;
grant all    on public.notes, public.todos to service_role;
