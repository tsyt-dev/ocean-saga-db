-- =========================================================================
-- Ocean Saga Cloud Web App — Supabase Database Setup & Schema
-- Run this in Supabase Dashboard -> SQL Editor
-- =========================================================================

-- 1. Create user_rosters table
create table if not exists public.user_rosters (
  user_id uuid references auth.users(id) on delete cascade primary key,
  updated_at timestamp with time zone default timezone('utc'::text, now()) not null,
  roster_data jsonb default '{
    "characters": {},
    "artifacts": {},
    "pets": {},
    "stones": {},
    "haki_tier": 0,
    "teams": {
      "team_1": {
        "name": "ทีมที่ 1 (หลัก)",
        "front": [null, null],
        "back": [null, null, null, null]
      },
      "team_2": {
        "name": "ทีมที่ 2",
        "front": [null, null],
        "back": [null, null, null, null]
      },
      "team_3": {
        "name": "ทีมที่ 3",
        "front": [null, null],
        "back": [null, null, null, null]
      }
    }
  }'::jsonb not null
);

-- 2. Enable Row Level Security (RLS)
alter table public.user_rosters enable row level security;

-- 3. RLS Policies: users can only view, insert, and update their own data
create policy "Users can view own roster"
  on public.user_rosters for select
  using (auth.uid() = user_id);

create policy "Users can insert own roster"
  on public.user_rosters for insert
  with check (auth.uid() = user_id);

create policy "Users can update own roster"
  on public.user_rosters for update
  using (auth.uid() = user_id);

-- 4. Auto-initialize empty roster (all 0) on new user sign-up
create or replace function public.handle_new_user()
returns trigger as $$
begin
  insert into public.user_rosters (user_id, roster_data)
  values (new.id, '{
    "characters": {},
    "artifacts": {},
    "pets": {},
    "stones": {},
    "haki_tier": 0,
    "teams": {
      "team_1": {
        "name": "ทีมที่ 1 (หลัก)",
        "front": [null, null],
        "back": [null, null, null, null]
      },
      "team_2": {
        "name": "ทีมที่ 2",
        "front": [null, null],
        "back": [null, null, null, null]
      },
      "team_3": {
        "name": "ทีมที่ 3",
        "front": [null, null],
        "back": [null, null, null, null]
      }
    }
  }'::jsonb)
  on conflict (user_id) do nothing;
  return new;
end;
$$ language plpgsql security definer;

-- Trigger on user registration
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();
