-- When a price was last actually read from the store. price_checked_at is also stamped on failed
-- tries (so they aren't retried at once), and price_history only grows when the price changes.
alter table public.wishlist_candidates add column if not exists price_read_at timestamptz;
update public.wishlist_candidates
set price_read_at = (price_history->-1->>'at')::timestamptz
where price_read_at is null and jsonb_array_length(coalesce(price_history, '[]'::jsonb)) > 0;
