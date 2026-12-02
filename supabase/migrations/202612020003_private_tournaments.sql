begin;
create schema if not exists bracket_brawl_private;
create extension if not exists pgcrypto with schema extensions;

create table bracket_brawl_private.rooms (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  code text unique check (code ~ '^[A-HJ-NP-Z2-9]{6}$' and code ~ '[2-9]' and code ~ '[A-Z]'),
  locked boolean not null default false,
  finished boolean not null default false,
  revision bigint not null default 0,
  state jsonb not null
);
create index rooms_owner on bracket_brawl_private.rooms (owner_id);
create table bracket_brawl_private.referees (
  room_id uuid not null references bracket_brawl_private.rooms(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  status text not null check (status in ('pending', 'approved', 'rejected', 'revoked')),
  assignments text[] not null default '{}',
  last_seen timestamptz not null default clock_timestamp(),
  primary key (room_id, user_id)
);
create index referees_user on bracket_brawl_private.referees (user_id);
create table bracket_brawl_private.join_quota (
  quota_key text primary key,
  window_id bigint not null,
  hits integer not null
);
alter table bracket_brawl_private.rooms enable row level security;
alter table bracket_brawl_private.referees enable row level security;
alter table bracket_brawl_private.join_quota enable row level security;
revoke all on bracket_brawl_private.rooms, bracket_brawl_private.referees,
  bracket_brawl_private.join_quota from public, anon, authenticated;

-- Realtime carries an invalidation only. The JWT and current permissions are
-- checked again when the client fetches the latest authoritative state.
create table public.bb_session_notices (
  -- A DELETE event can only carry the opaque primary key in the default replica identity.
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  version bigint not null default 1
);
alter table public.bb_session_notices enable row level security;
revoke all on public.bb_session_notices from public, anon, authenticated;
grant select on public.bb_session_notices to authenticated;
create policy bb_notice_own on public.bb_session_notices for select to authenticated
  using (user_id = (select auth.uid()));
alter publication supabase_realtime add table public.bb_session_notices;

create function bracket_brawl_private.notify_room(room uuid, everyone boolean default true)
returns void language sql set search_path = '' as $$
  insert into public.bb_session_notices as n (user_id)
  select user_id from (
    select owner_id as user_id from bracket_brawl_private.rooms where id = room
    union
    select user_id from bracket_brawl_private.referees where room_id = room and everyone
  ) recipients order by user_id
  on conflict (user_id) do update set version = n.version + 1;
$$;

create function bracket_brawl_private.issue_code()
returns text language plpgsql set search_path = '' as $$
declare
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  candidate text;
  octet integer;
begin
  -- Serialize allocation, including the subsequent INSERT or UPDATE.
  perform pg_advisory_xact_lock(621202603);
  loop
    candidate := '';
    while length(candidate) < 6 loop
      -- One byte is an exact multiple of the 32-symbol alphabet.
      octet := get_byte(extensions.gen_random_bytes(1), 0);
      candidate := candidate || substr(alphabet, 1 + octet % length(alphabet), 1);
    end loop;
    exit when candidate ~ '[2-9]' and candidate ~ '[A-Z]'
      and not exists (select 1 from bracket_brawl_private.rooms where code = candidate);
  end loop;
  return candidate;
end;
$$;

create function bracket_brawl_private.valid_state(snapshot jsonb)
returns boolean language sql immutable set search_path = '' as $$
  select coalesce(
    jsonb_typeof(snapshot) = 'object'
    and octet_length(snapshot::text) <= 1500000
    and jsonb_typeof(snapshot->'name') = 'string'
    and length(btrim(snapshot->>'name')) between 1 and 48
    and jsonb_typeof(snapshot->'teams') = 'array'
    and jsonb_typeof(snapshot->'rounds') = 'array', false);
$$;

create function public.bb_room_create(snapshot jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  room uuid;
begin
  if me is null or coalesce(auth.jwt()->>'is_anonymous', 'true') <> 'false' then
    raise exception 'Se requiere una cuenta de administrador' using errcode = '42501';
  end if;
  if not bracket_brawl_private.valid_state(snapshot) then
    raise exception 'Datos del torneo no válidos' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(621202603);
  if (select count(*) from bracket_brawl_private.rooms where owner_id = me and not finished) >= 10 then
    raise exception 'Se alcanzó el límite de sesiones activas' using errcode = '22023';
  end if;
  insert into bracket_brawl_private.rooms (owner_id, code, state)
    values (me, bracket_brawl_private.issue_code(), snapshot) returning id into room;
  perform bracket_brawl_private.notify_room(room);
  return room;
end;
$$;

create function public.bb_room_list()
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(entry order by entry->>'name', entry->>'id'), '[]'::jsonb) from (
    select jsonb_build_object('id', id, 'name', state->>'name', 'role', 'owner',
      'status', 'approved', 'finished', finished) entry
    from bracket_brawl_private.rooms where owner_id = auth.uid()
    union all
    select jsonb_build_object('id', room_id, 'name',
      case when m.status = 'approved' then r.state->>'name' end,
      'role', 'referee', 'status', m.status, 'finished', r.finished)
    from bracket_brawl_private.referees m join bracket_brawl_private.rooms r on r.id = room_id
    where m.user_id = auth.uid()
  ) mine;
$$;

create function public.bb_room_get(room uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  r bracket_brawl_private.rooms;
  m bracket_brawl_private.referees;
begin
  select * into r from bracket_brawl_private.rooms where id = room;
  if auth.uid() is not null and auth.uid() = r.owner_id then
    return jsonb_build_object('state', r.state, 'revision', r.revision, 'role', 'owner',
      'code', r.code, 'locked', r.locked, 'finished', r.finished,
      'referees', (select coalesce(jsonb_agg(
        jsonb_build_object('id', user_id, 'name', name, 'status', status,
          'assignments', assignments, 'lastSeen', last_seen) order by last_seen desc), '[]'::jsonb)
        from bracket_brawl_private.referees where room_id = room));
  end if;
  select * into m from bracket_brawl_private.referees
    where room_id = room and user_id = auth.uid() and status = 'approved';
  if not found then raise exception 'Acceso a la sesión no disponible' using errcode = '42501'; end if;
  return jsonb_build_object('state', r.state, 'revision', r.revision, 'role', 'referee',
    'finished', r.finished, 'assignments', m.assignments);
end;
$$;

create function bracket_brawl_private.consume_join_attempt(key text, bucket bigint, max_hits integer)
returns boolean language sql set search_path = '' as $$
  with counted as (
    insert into bracket_brawl_private.join_quota as q values (key, bucket, 1)
    on conflict (quota_key) do update set window_id = excluded.window_id,
      hits = case when q.window_id = excluded.window_id then q.hits + 1 else 1 end
    where q.window_id < excluded.window_id or (q.window_id = excluded.window_id and q.hits < max_hits)
    returning 1
  ) select exists (select 1 from counted);
$$;

create function public.bb_room_join(invite text, referee_name text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  r bracket_brawl_private.rooms;
  m bracket_brawl_private.referees;
  bucket bigint := floor(extract(epoch from statement_timestamp()) / 900);
  unavailable constant jsonb := '{"status":"unavailable"}'::jsonb;
begin
  if me is null or coalesce(auth.jwt()->>'is_anonymous', 'false') <> 'true' then
    raise exception 'Se requiere una sesión de árbitro' using errcode = '42501';
  end if;
  referee_name := btrim(referee_name);
  if invite is null or invite !~ '^[A-HJ-NP-Z2-9]{6}$' or invite !~ '[2-9]' or invite !~ '[A-Z]'
    or referee_name is null or length(referee_name) not between 2 and 32 or referee_name ~ '[[:cntrl:]]' then
    return unavailable;
  end if;
  -- The aggregate cap also applies when an attacker rotates anonymous identities.
  if not bracket_brawl_private.consume_join_attempt('global', bucket, 240) then return unavailable; end if;
  if not bracket_brawl_private.consume_join_attempt('user:' || me, bucket, 8) then return unavailable; end if;
  delete from bracket_brawl_private.join_quota where window_id < bucket - 4;
  select * into r from bracket_brawl_private.rooms
    where code = invite and not locked and not finished for update;
  if not found then return unavailable; end if;
  select * into m from bracket_brawl_private.referees where room_id = r.id and user_id = me;
  if m.status in ('pending', 'approved') then
    return jsonb_build_object('id', r.id, 'status', m.status);
  end if;
  if m.status is not null or
     (select count(*) from bracket_brawl_private.referees where room_id = r.id) >= 64 or
     (select count(*) from bracket_brawl_private.referees where user_id = me and status = 'pending') >= 5
    then return unavailable; end if;
  insert into bracket_brawl_private.referees (room_id, user_id, name, status)
    values (r.id, me, referee_name, 'pending');
  perform bracket_brawl_private.notify_room(r.id, false);
  return jsonb_build_object('id', r.id, 'status', 'pending');
end;
$$;

create function public.bb_room_manage(room uuid, action text, referee uuid default null, match_ids text[] default '{}')
returns void language plpgsql security definer set search_path = '' as $$
declare r bracket_brawl_private.rooms;
begin
  select * into r from bracket_brawl_private.rooms
    where id = room and owner_id = auth.uid() and not finished for update;
  if not found then raise exception 'Operación reservada al administrador' using errcode = '42501'; end if;
  case action
    when 'rotate' then
      update bracket_brawl_private.rooms set code = bracket_brawl_private.issue_code() where id = room;
      update bracket_brawl_private.referees set status = 'rejected' where room_id = room and status = 'pending';
    when 'lock' then update bracket_brawl_private.rooms set locked = true where id = room;
    when 'unlock' then update bracket_brawl_private.rooms set locked = false where id = room;
    when 'finish' then
      update bracket_brawl_private.rooms set code = null, locked = true, finished = true where id = room;
      update bracket_brawl_private.referees set status = 'rejected' where room_id = room and status = 'pending';
    when 'approve' then
      update bracket_brawl_private.referees set status = 'approved' where room_id = room and user_id = referee and status = 'pending';
    when 'reject' then
      update bracket_brawl_private.referees set status = 'rejected' where room_id = room and user_id = referee and status = 'pending';
    when 'revoke' then
      update bracket_brawl_private.referees set status = 'revoked', assignments = '{}' where room_id = room and user_id = referee and status = 'approved';
    when 'assign' then
      if match_ids is null or cardinality(match_ids) > 256 or exists (
        select 1 from unnest(match_ids) requested(id) where id is null or not exists (
          select 1 from jsonb_array_elements(r.state->'rounds') rd,
            jsonb_array_elements(rd->'matches') mt
          where mt->>'id' = requested.id and mt#>>'{teamIds,1}' is not null
        )
      ) then raise exception 'Asignación no válida' using errcode = '22023'; end if;
      update bracket_brawl_private.referees set assignments = match_ids
        where room_id = room and user_id = referee and status = 'approved';
    else raise exception 'Operación desconocida' using errcode = '22023';
  end case;
  perform bracket_brawl_private.notify_room(room);
end;
$$;

create function public.bb_room_heartbeat(room uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  update bracket_brawl_private.referees set last_seen = clock_timestamp()
    where room_id = room and user_id = auth.uid() and status = 'approved'
    and last_seen < statement_timestamp() - interval '30 seconds';
  if found then perform bracket_brawl_private.notify_room(room, false); end if;
end;
$$;

create function public.bb_room_save(room uuid, expected bigint, snapshot jsonb)
returns bigint language plpgsql security definer set search_path = '' as $$
declare r bracket_brawl_private.rooms;
begin
  select * into r from bracket_brawl_private.rooms
    where id = room and owner_id = auth.uid() and not finished for update;
  if not found then raise exception 'Operación reservada al administrador' using errcode = '42501'; end if;
  if expected is distinct from r.revision then raise exception 'El torneo cambió en otro dispositivo' using errcode = 'PT409'; end if;
  if not bracket_brawl_private.valid_state(snapshot) then
    raise exception 'Datos del torneo no válidos' using errcode = '22023';
  end if;
  update bracket_brawl_private.rooms set state = snapshot, revision = revision + 1 where id = room;
  perform bracket_brawl_private.notify_room(room);
  return r.revision + 1;
end;
$$;

create function public.bb_room_result(room uuid, expected bigint, match_id text,
  first_score integer default null, second_score integer default null, battle_key text default null)
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  r bracket_brawl_private.rooms;
  rd jsonb;
  mt jsonb;
  candidate jsonb;
  path text[];
  round_index integer;
  match_index integer;
  format text;
  best_of integer;
  target integer;
  draw boolean;
  winner text;
begin
  -- Every mutation with permission consequences or scores takes the same room lock.
  select * into r from bracket_brawl_private.rooms where id = room and not finished for update;
  if not found or not exists (
    select 1 from bracket_brawl_private.referees where room_id = room and user_id = auth.uid()
      and status = 'approved' and match_id = any(assignments)
  ) then raise exception 'Enfrentamiento sin permiso de edición' using errcode = '42501'; end if;
  if expected is distinct from r.revision then raise exception 'El torneo cambió en otro dispositivo' using errcode = 'PT409'; end if;
  select a.value, b.value, (a.ord - 1)::integer, (b.ord - 1)::integer into rd, mt, round_index, match_index
    from jsonb_array_elements(r.state->'rounds') with ordinality a(value, ord),
         jsonb_array_elements(a.value->'matches') with ordinality b(value, ord)
    where b.value->>'id' = match_id;
  if mt is null or mt#>>'{teamIds,1}' is null or mt->>'winnerId' is not null or mt->>'draw' = 'true' then
    raise exception 'El resultado ya está cerrado o el cruce no existe' using errcode = '22023';
  end if;
  format := coalesce(r.state->>'format', 'knockout');
  if format <> 'roundrobin' and exists (
    select 1 from jsonb_array_elements(r.state->'rounds') with ordinality a(value, ord)
    where a.ord > round_index + 1 and coalesce(a.value->>'isBronze', 'false') <> 'true'
      and (format <> 'groups' or a.value->>'phase' = 'playoffs')
    ) then raise exception 'La ronda está cerrada' using errcode = '22023'; end if;
  path := array['rounds', round_index::text, 'matches', match_index::text];
  if battle_key is not null then
    -- Candidates are derived from history synced by the authenticated owner.
    -- The referee can confirm a candidate by key, never supply its result or metadata.
    if first_score is not null or second_score is not null or length(battle_key) > 320 then
      raise exception 'Partida inválida' using errcode = '22023';
    end if;
    select value into candidate from jsonb_array_elements(coalesce(mt->'reviewCandidates', '[]')) where value->>'key' = battle_key;
    if candidate is null or jsonb_array_length(coalesce(mt->'apiGames','[]')) >= 30 or exists (
      select 1 from jsonb_array_elements(r.state->'rounds') a, jsonb_array_elements(a->'matches') b,
        jsonb_array_elements(coalesce(b->'apiGames','[]')) g where g->>'key' = battle_key
    ) then raise exception 'La partida ya no está disponible para confirmar' using errcode = '22023'; end if;
    mt := jsonb_set(mt, '{apiGames}', coalesce(mt->'apiGames', '[]'::jsonb) || jsonb_build_array(candidate));
  else
    best_of := coalesce(mt->>'playedBestOf', mt->>'bestOf', rd->>'bestOf', r.state#>>'{scoring,bestOf}', '1')::integer;
    if best_of not in (1, 3, 5, 7) then raise exception 'Serie inválida' using errcode = '22023'; end if;
    target := (best_of + 1) / 2;
    draw := first_score = second_score and (
      format in ('roundrobin', 'swiss') or (format = 'groups' and coalesce(rd->>'phase','') <> 'playoffs'));
    if first_score is null or second_score is null or first_score not between 0 and target or second_score not between 0 and target
      or (first_score = second_score and not draw and first_score = target)
      or (draw and first_score = target) then raise exception 'Marcador inválido para esta serie' using errcode = '22023'; end if;
    winner := case
      when first_score > second_score and first_score = target then mt#>>'{teamIds,0}'
      when second_score > first_score and second_score = target then mt#>>'{teamIds,1}'
    end;
    mt := mt || jsonb_build_object('scores', array[first_score, second_score], 'draw', draw,
      'winnerId', winner, 'playedBestOf', best_of);
  end if;
  update bracket_brawl_private.rooms set state = jsonb_set(state, path, mt), revision = revision + 1 where id = room;
  perform bracket_brawl_private.notify_room(room);
  return r.revision + 1;
end;
$$;

revoke all on all functions in schema bracket_brawl_private from public, anon, authenticated;
do $$
declare
  signature regprocedure;
begin
  for signature in select oid::regprocedure from pg_proc
    where pronamespace = 'public'::regnamespace and proname in (
      'bb_room_create', 'bb_room_list', 'bb_room_get', 'bb_room_join', 'bb_room_manage',
      'bb_room_heartbeat', 'bb_room_save', 'bb_room_result')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', signature);
    execute format('grant execute on function %s to authenticated', signature);
  end loop;
end;
$$;
commit;
