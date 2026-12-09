-- One row of saved tracker state per user, shared by the app and the Chrome
-- extension. This table was created by hand in the Supabase dashboard before
-- migrations were kept in this repo; this file records it as it exists in
-- production so a fresh project can be set up from supabase/migrations alone.
--
-- Everything here is idempotent and a no-op where the table already exists.
-- The app's saves rely on user_id being the primary key: it is what makes
-- "no row for this user" a clean PGRST116 on select, and what lets the
-- optimistic update (`... where user_id = $1 and updated_at = $2`) target
-- exactly one row.
create table if not exists public.user_data (
  user_id uuid primary key references auth.users (id),
  state jsonb not null,
  updated_at timestamptz default now()
);

alter table public.user_data enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'user_data'
      and policyname = 'Users can manage their own data'
  ) then
    create policy "Users can manage their own data" on public.user_data
      for all
      using (auth.uid() = user_id);
  end if;
end
$$;
