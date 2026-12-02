begin;
create schema if not exists bracket_brawl_private;
revoke all on schema bracket_brawl_private from public, anon, authenticated;

create table if not exists bracket_brawl_private.public_api_quota (
  id boolean primary key check (id),
  minute_id bigint not null,
  minute_used integer not null,
  day_id bigint not null,
  day_used integer not null
);

create or replace function public.consume_public_brawl_quota()
returns text
language plpgsql security definer
set search_path = ''
as $$
declare
  minute_now bigint := floor(extract(epoch from statement_timestamp()) / 60);
  day_now bigint := minute_now / 1440;
  outcome text;
begin
  insert into bracket_brawl_private.public_api_quota as q
    values (true, minute_now, 1, day_now, 1)
  on conflict (id) do update set
    minute_id = greatest(q.minute_id, excluded.minute_id),
    minute_used = case when q.minute_id < excluded.minute_id then 1 else q.minute_used + 1 end,
    day_id = greatest(q.day_id, excluded.day_id),
    day_used = case when q.day_id < excluded.day_id then 1 else q.day_used + 1 end
  where (q.minute_id < excluded.minute_id or q.minute_used < 60)
    and (q.day_id < excluded.day_id or q.day_used < 6000)
  returning 'ok' into outcome;
  if outcome is not null then return outcome; end if;
  select case when day_id >= day_now and day_used >= 6000 then 'day' else 'minute' end
    into outcome from bracket_brawl_private.public_api_quota where id = true;
  return outcome;
end;
$$;
revoke all on function public.consume_public_brawl_quota() from public, anon, authenticated;
grant execute on function public.consume_public_brawl_quota() to service_role;
commit;
