-- The result check on each made picture, and why a picture was made again.
alter table public.photo_set_shots drop constraint if exists photo_set_shots_status_check;
-- 'checking': saved, and Claude is looking at it.
alter table public.photo_set_shots add constraint photo_set_shots_status_check check (status in ('sending', 'queued', 'saving', 'checking', 'ready', 'failed'));
-- What looks wrong with a finished picture, in the words the person sees. Null means nothing, or that it couldn't be checked.
alter table public.photo_set_shots add column if not exists problem text;
-- Made again by Valette after a failed check, so it doesn't use up one of the person's redos.
alter table public.photo_set_shots add column if not exists auto boolean not null default false;
-- What the person (or the check) said was wrong with the try before; it goes into the request.
alter table public.photo_set_shots add column if not exists wrong text check (wrong in ('face', 'hair', 'body', 'skin', 'pose'));
