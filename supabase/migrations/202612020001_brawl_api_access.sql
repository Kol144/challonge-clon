begin;
create schema if not exists bracket_brawl_private;
revoke all on schema bracket_brawl_private from public, anon, authenticated;

create table if not exists bracket_brawl_private.api_members (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role text not null check (role in ('admin', 'referee'))
);
create table if not exists bracket_brawl_private.api_quota (
  quota_key text primary key,
  window_id bigint not null,
  used integer not null
);

create or replace function public.consume_brawl_api_quota()
returns text
language plpgsql security definer
set search_path = ''
as $$
declare
  caller uuid := auth.uid();
  minute_id bigint := floor(extract(epoch from statement_timestamp()) / 60);
  day_id bigint := minute_id / 1440;
  hits integer;
begin
  if caller is null or not exists (
    select 1 from bracket_brawl_private.api_members where user_id = caller
  ) then return 'forbidden'; end if;

  insert into bracket_brawl_private.api_quota as q values ('user:' || caller, minute_id, 1)
  on conflict (quota_key) do update set window_id = excluded.window_id,
    used = case when q.window_id = excluded.window_id then q.used + 1 else 1 end
  where q.window_id < excluded.window_id or (q.window_id = excluded.window_id and q.used < 60)
  returning used into hits;
  if hits is null then return 'minute'; end if;

  insert into bracket_brawl_private.api_quota as q values ('global:day', day_id, 1)
  on conflict (quota_key) do update set window_id = excluded.window_id,
    used = case when q.window_id = excluded.window_id then q.used + 1 else 1 end
  where q.window_id < excluded.window_id or (q.window_id = excluded.window_id and q.used < 6000)
  returning used into hits;
  if hits is null then return 'day'; end if;
  return 'ok';
end;
$$;
revoke all on function public.consume_brawl_api_quota() from public, anon, authenticated;
grant execute on function public.consume_brawl_api_quota() to authenticated;
commit;
