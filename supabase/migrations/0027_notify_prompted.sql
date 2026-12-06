-- Set when someone answers "Not now" to morning notifications, so the setup step stops asking.
alter table public.profiles add column if not exists notify_prompted boolean not null default false;
