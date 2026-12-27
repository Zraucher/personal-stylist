-- What the photo check said about each dropped photo, so a photo is only paid for once.
alter table public.photo_sets add column if not exists readings jsonb not null default '[]'::jsonb;
