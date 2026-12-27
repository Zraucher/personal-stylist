-- Profile photo studio: a set of 8 pictures made from a person's own photos.
-- Files live in the closet bucket under <user id>/studio/<set id>/. Only the server writes these tables,
-- so nobody can point a row at someone else's file or reset their own limits.
create table if not exists public.photo_sets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'checking' check (status in ('checking', 'front', 'angles', 'review', 'applied', 'discarded', 'failed')),
  consent_version int not null,
  -- The chosen reference photos: { "photos": [paths], "faces": [paths] }
  refs jsonb,
  front_path text,
  -- Set when the first picture is ordered; the monthly limit counts these.
  started_at timestamptz,
  -- When the current status began.
  since timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create unique index if not exists photo_sets_one_open on public.photo_sets (user_id) where status in ('checking', 'front', 'angles', 'review');
create index if not exists photo_sets_user on public.photo_sets (user_id, started_at);

create table if not exists public.photo_set_shots (
  id uuid primary key default gen_random_uuid(),
  set_id uuid not null references public.photo_sets(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  angle text not null check (angle in ('000', '045', '090', '135', '180', '225', '270', '315')),
  attempt int not null,
  -- body: the first front. face: the head corrected on a finished picture. angle: turned from the approved front.
  step text not null check (step in ('body', 'face', 'angle')),
  status text not null default 'sending' check (status in ('sending', 'queued', 'saving', 'ready', 'failed')),
  job_url text,
  image_path text,
  usd numeric(8, 4) not null default 0,
  -- When the current status began. An old 'sending' or 'saving' row means the server stopped partway.
  since timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (set_id, angle, attempt)
);
create index if not exists photo_set_shots_user on public.photo_set_shots (user_id);

alter table public.photo_sets enable row level security;
alter table public.photo_set_shots enable row level security;
revoke all on public.photo_sets, public.photo_set_shots from anon, authenticated;
grant select on public.photo_sets, public.photo_set_shots to authenticated;
drop policy if exists "read own photo sets" on public.photo_sets;
create policy "read own photo sets" on public.photo_sets for select using ((select auth.uid()) = user_id);
drop policy if exists "read own photo set shots" on public.photo_set_shots;
create policy "read own photo set shots" on public.photo_set_shots for select using ((select auth.uid()) = user_id);

-- Made pictures get a label and are never used as references for a new set.
alter table public.profile_photos add column if not exists source text not null default 'upload' check (source in ('upload', 'made'));
