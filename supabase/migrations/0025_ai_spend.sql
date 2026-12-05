-- What each person's AI calls cost per UTC day, so the app can stop at a daily cap.
create table if not exists public.ai_spend (
  user_id uuid not null references auth.users(id) on delete cascade,
  day date not null default (now() at time zone 'utc')::date,
  usd numeric(10, 4) not null default 0,
  primary key (user_id, day)
);

alter table public.ai_spend enable row level security;
drop policy if exists "read own ai spend" on public.ai_spend;
create policy "read own ai spend" on public.ai_spend for select using (auth.uid() = user_id);

-- The only way to write: adds to the caller's own row for today. Positive, small amounts only,
-- so nobody can wipe their total with a negative number.
create or replace function public.add_ai_spend(amount numeric) returns numeric
language plpgsql security definer set search_path = public as $$
declare total numeric;
begin
  if auth.uid() is null or amount is null or amount <= 0 or amount > 5 then
    return null;
  end if;
  insert into public.ai_spend (user_id, day, usd)
  values (auth.uid(), (now() at time zone 'utc')::date, amount)
  on conflict (user_id, day) do update set usd = public.ai_spend.usd + excluded.usd
  returning usd into total;
  return total;
end $$;

revoke execute on function public.add_ai_spend(numeric) from public, anon;
grant execute on function public.add_ai_spend(numeric) to authenticated;
