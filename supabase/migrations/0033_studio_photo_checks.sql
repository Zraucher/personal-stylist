-- How many studio photos each person had checked per UTC day. Kept apart from the set, so deleting a set doesn't reset it.
alter table public.ai_spend add column if not exists studio_photos int not null default 0;

-- Counts n more photos for today and says yes, or changes nothing and says no when that would pass the limit.
-- One statement, so two checks at once can't both slip under it. Server only.
create or replace function public.claim_photo_checks(p_user uuid, n int, daily_max int) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if p_user is null or n is null or n <= 0 or daily_max is null or n > daily_max then
    return false;
  end if;
  insert into public.ai_spend (user_id, day, studio_photos)
  values (p_user, (now() at time zone 'utc')::date, n)
  on conflict (user_id, day) do update set studio_photos = public.ai_spend.studio_photos + excluded.studio_photos
  where public.ai_spend.studio_photos + excluded.studio_photos <= daily_max;
  return found;
end $$;

revoke execute on function public.claim_photo_checks(uuid, int, int) from public, anon, authenticated;
grant execute on function public.claim_photo_checks(uuid, int, int) to service_role;
