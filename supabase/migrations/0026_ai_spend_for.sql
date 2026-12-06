-- Server jobs (crons) run without a user session: let only the service role add to a named person's total.
create or replace function public.add_ai_spend_for(p_user uuid, amount numeric) returns numeric
language plpgsql security definer set search_path = public as $$
declare total numeric;
begin
  if p_user is null or amount is null or amount <= 0 or amount > 5 then
    return null;
  end if;
  insert into public.ai_spend (user_id, day, usd)
  values (p_user, (now() at time zone 'utc')::date, amount)
  on conflict (user_id, day) do update set usd = public.ai_spend.usd + excluded.usd
  returning usd into total;
  return total;
end $$;

revoke execute on function public.add_ai_spend_for(uuid, numeric) from public, anon, authenticated;
grant execute on function public.add_ai_spend_for(uuid, numeric) to service_role;
