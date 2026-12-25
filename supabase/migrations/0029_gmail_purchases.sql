-- Opt-in weekly Gmail scan for clothing orders.
-- gmail_links holds each person's encrypted Google token. RLS on with no policies: only the server's service role reads it.
create table if not exists public.gmail_links (
  user_id uuid primary key references auth.users(id) on delete cascade,
  token_enc text not null,
  broken boolean not null default false,
  last_scan_at timestamptz,
  last_try_at timestamptz,
  created_at timestamptz not null default now()
);
alter table public.gmail_links enable row level security;
revoke all on public.gmail_links from anon, authenticated;

-- Pieces found in order emails, waiting for the person to add or skip them. No email text is kept.
create table if not exists public.found_purchases (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  dedupe_key text not null,
  brand text,
  name text not null,
  color text,
  size text,
  price numeric(10, 2),
  quantity integer not null default 1,
  url text,
  ordered_on date,
  status text not null default 'pending' check (status in ('pending', 'added', 'skipped')),
  created_at timestamptz not null default now(),
  unique (user_id, dedupe_key)
);
alter table public.found_purchases enable row level security;
revoke all on public.found_purchases from anon, authenticated;
grant select on public.found_purchases to authenticated;
grant update (status) on public.found_purchases to authenticated;
drop policy if exists "read own found purchases" on public.found_purchases;
create policy "read own found purchases" on public.found_purchases for select using (auth.uid() = user_id);
drop policy if exists "update own found purchases" on public.found_purchases;
create policy "update own found purchases" on public.found_purchases for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
