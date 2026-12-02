-- Videoanalys: uppladdad matchvideo, taggning med kortkommandon och automatiska klipp.
--
-- Bygger på FloorballTactix befintliga tabeller: teams, team_members, players och
-- games. Inget befintligt schema ändras, utom en trigger på teams som skapar
-- analysinställningar och standardtaggar för nya lag.
--
-- Konventioner
--   * Alla tabeller har team_id och RLS bygger på det. Alla medlemmar i laget kan
--     läsa, och tränarrollerna (is_coach: head_coach, assistant_coach,
--     stats_coach) kan skriva.
--   * Tider på en video är sekunder från filens början (video_t).
--   * Positioner på planen anges i meter på en 40 x 20 m plan, normaliserad så att
--     det egna laget alltid anfaller mot x = 40. Zonen räknas fram från x.
--   * Byten, spelsituation och klocka lagras som ändringspunkter ("från t gäller
--     X"). Intervallen härleds, så det fungerar att tagga fram och tillbaka.
--   * Klipp är tidsintervall på videon. Inga filer skapas vid taggning.
--   * Uppladdning, transkodning och uppspelning sköts av videotjänsten (FastAPI på
--     Modal). Den använder tabellen videos och RPC:erna create_job, job_report,
--     job_storage_cleanup och job_storage_cleanup_done.

create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------- typer

create type public.side as enum ('own', 'opp');
create type public.event_origin as enum ('manual', 'auto');
create type public.review_status as enum ('pending', 'approved', 'rejected', 'edited');
create type public.video_source as enum ('fixed', 'auto_cam', 'broadcast', 'unknown');
create type public.video_status as enum ('created', 'uploading', 'uploaded', 'processing', 'ready', 'failed');
create type public.job_status as enum ('queued', 'running', 'succeeded', 'failed', 'cancelled');
create type public.clock_anchor_kind as enum ('period_start', 'sync', 'period_end');

-- ---------------------------------------------------------------- behörighet

create or replace function public.is_team_member(p_team_id uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.team_members
    where team_id = p_team_id and user_id = auth.uid()
  );
$$;

-- ---------------------------------------------------------------- inställningar

create table public.analysis_settings (
  team_id          uuid primary key references public.teams (id) on delete cascade,
  clip_pre_s       numeric(6,2) not null default 5 check (clip_pre_s >= 0 and clip_pre_s <= 120),
  clip_post_s      numeric(6,2) not null default 5 check (clip_post_s >= 0 and clip_post_s <= 120),
  period_length_s  integer not null default 1200 check (period_length_s > 0),
  periods          smallint not null default 3 check (periods between 1 and 5),
  keep_originals   integer default 5 check (keep_originals is null or keep_originals between 0 and 1000),
  updated_at       timestamptz not null default now()
);
comment on column public.analysis_settings.keep_originals is
  'Spara originalfiler för så många av de senaste matcherna; null = spara alla, 0 = radera efter transkodning.';

-- ---------------------------------------------------------------- femmor per match

-- Femmor för en match i videoanalysen. side = vilket lag femman tillhör.
create table public.game_lines (
  id          uuid primary key default gen_random_uuid(),
  team_id     uuid not null references public.teams (id) on delete cascade,
  game_id     uuid not null references public.games (id) on delete cascade,
  side        public.side not null default 'own',
  name        text not null,
  hotkey      text check (hotkey is null or length(hotkey) = 1),
  sort        smallint not null default 0,
  created_at  timestamptz not null default now()
);
create index game_lines_game_idx on public.game_lines (game_id);
create index game_lines_team_idx on public.game_lines (team_id);
create unique index game_lines_hotkey_uniq on public.game_lines (game_id, hotkey) where hotkey is not null;

create table public.game_line_members (
  line_id    uuid not null references public.game_lines (id) on delete cascade,
  player_id  uuid not null references public.players (id) on delete cascade,
  team_id    uuid not null references public.teams (id) on delete cascade,
  slot       text,
  primary key (line_id, player_id)
);
create index game_line_members_player_idx on public.game_line_members (player_id);
create index game_line_members_team_idx on public.game_line_members (team_id);

-- ---------------------------------------------------------------- video

create table public.videos (
  id                   uuid primary key default gen_random_uuid(),
  team_id              uuid not null references public.teams (id) on delete cascade,
  game_id              uuid not null references public.games (id) on delete cascade,
  title                text,
  part_index           smallint not null default 1,
  source_type          public.video_source not null default 'unknown',
  status               public.video_status not null default 'created',
  storage_backend      text not null default 'local',
  original_key         text,
  original_bytes       bigint,
  original_deleted_at  timestamptz,
  proxy_key            text,
  poster_key           text,
  duration_s           numeric(10,3) check (duration_s is null or duration_s > 0),
  fps                  numeric(7,3),
  width                integer,
  height               integer,
  error                text,
  created_at           timestamptz not null default now()
);
create index videos_game_idx on public.videos (game_id);
create index videos_team_idx on public.videos (team_id);

-- Bakgrundsjobb (transkodning). Workern autentiserar sig per jobb med en
-- engångstoken vars hash ligger i job_secrets, så den behöver ingen service role.
create table public.jobs (
  id           uuid primary key default gen_random_uuid(),
  team_id      uuid not null references public.teams (id) on delete cascade,
  video_id     uuid references public.videos (id) on delete cascade,
  kind         text not null,
  status       public.job_status not null default 'queued',
  progress     real not null default 0 check (progress between 0 and 1),
  message      text,
  params       jsonb not null default '{}'::jsonb,
  result       jsonb,
  created_by   uuid default auth.uid(),
  created_at   timestamptz not null default now(),
  started_at   timestamptz,
  finished_at  timestamptz
);
create index jobs_video_idx on public.jobs (video_id, created_at desc);
create index jobs_team_idx on public.jobs (team_id, created_at desc);

create table public.job_secrets (
  job_id      uuid primary key references public.jobs (id) on delete cascade,
  token_hash  text not null
);

-- "Vid video_t visade matchklockan clock_s (förfluten tid i perioden)."
create table public.clock_anchors (
  id          uuid primary key default gen_random_uuid(),
  team_id     uuid not null references public.teams (id) on delete cascade,
  video_id    uuid not null references public.videos (id) on delete cascade,
  video_t     numeric(10,3) not null check (video_t >= 0),
  period      smallint not null check (period between 1 and 5),
  clock_s     numeric(8,3) not null check (clock_s >= 0),
  kind        public.clock_anchor_kind not null default 'sync',
  origin      public.event_origin not null default 'manual',
  confidence  real,
  created_at  timestamptz not null default now()
);
create index clock_anchors_video_idx on public.clock_anchors (video_id, video_t);
create index clock_anchors_team_idx on public.clock_anchors (team_id);

-- "Från video_t är femma X på plan för lag S." line_id null = ingen femma.
create table public.line_changes (
  id             uuid primary key default gen_random_uuid(),
  team_id        uuid not null references public.teams (id) on delete cascade,
  video_id       uuid not null references public.videos (id) on delete cascade,
  side           public.side not null default 'own',
  video_t        numeric(10,3) not null check (video_t >= 0),
  line_id        uuid references public.game_lines (id) on delete cascade,
  origin         public.event_origin not null default 'manual',
  confidence     real,
  review_status  public.review_status not null default 'approved',
  created_at     timestamptz not null default now()
);
create index line_changes_video_idx on public.line_changes (video_id, side, video_t);
create index line_changes_line_idx on public.line_changes (line_id);
create index line_changes_team_idx on public.line_changes (team_id);

-- "Från video_t står spelaren i mål för lag S." player_id null = tom kasse.
create table public.goalie_changes (
  id          uuid primary key default gen_random_uuid(),
  team_id     uuid not null references public.teams (id) on delete cascade,
  video_id    uuid not null references public.videos (id) on delete cascade,
  side        public.side not null default 'own',
  video_t     numeric(10,3) not null check (video_t >= 0),
  player_id   uuid references public.players (id) on delete cascade,
  origin      public.event_origin not null default 'manual',
  created_at  timestamptz not null default now()
);
create index goalie_changes_video_idx on public.goalie_changes (video_id, side, video_t);
create index goalie_changes_player_idx on public.goalie_changes (player_id);
create index goalie_changes_team_idx on public.goalie_changes (team_id);

-- "Från video_t är spelsituationen own_skaters mot opp_skaters."
create table public.game_state_changes (
  id           uuid primary key default gen_random_uuid(),
  team_id      uuid not null references public.teams (id) on delete cascade,
  video_id     uuid not null references public.videos (id) on delete cascade,
  video_t      numeric(10,3) not null check (video_t >= 0),
  own_skaters  smallint not null check (own_skaters between 0 and 6),
  opp_skaters  smallint not null check (opp_skaters between 0 and 6),
  own_goalie   boolean not null default true,
  opp_goalie   boolean not null default true,
  origin       public.event_origin not null default 'manual',
  confidence   real,
  created_at   timestamptz not null default now()
);
create index game_state_changes_video_idx on public.game_state_changes (video_id, video_t);
create index game_state_changes_team_idx on public.game_state_changes (team_id);

-- ---------------------------------------------------------------- taggning

create table public.event_types (
  id                uuid primary key default gen_random_uuid(),
  team_id           uuid not null references public.teams (id) on delete cascade,
  key               text not null check (key ~ '^[a-z0-9_]+$'),
  name              text not null,
  category          text,
  hotkey            text check (hotkey is null or length(hotkey) = 1),
  color             text not null default '#64748b',
  default_side      public.side not null default 'own',
  asks_side         boolean not null default false,
  asks_position     boolean not null default true,
  player_role_label text,
  attribute_schema  jsonb not null default '{"fields": []}'::jsonb,
  clip_pre_s        numeric(6,2) check (clip_pre_s is null or clip_pre_s between 0 and 120),
  clip_post_s       numeric(6,2) check (clip_post_s is null or clip_post_s between 0 and 120),
  is_auto           boolean not null default false,
  is_active         boolean not null default true,
  sort              smallint not null default 0,
  created_at        timestamptz not null default now(),
  unique (team_id, key)
);
create unique index event_types_hotkey_uniq on public.event_types (team_id, lower(hotkey))
  where hotkey is not null and is_active;

-- Taggar i videoanalysen (inte att förväxla med games.events, som är
-- livestatistiken från matchsidan).
create table public.events (
  id              uuid primary key default gen_random_uuid(),
  team_id         uuid not null references public.teams (id) on delete cascade,
  game_id         uuid not null references public.games (id) on delete cascade,
  video_id        uuid not null references public.videos (id) on delete cascade,
  event_type_id   uuid not null references public.event_types (id) on delete restrict,
  origin          public.event_origin not null default 'manual',
  video_t         numeric(10,3) not null check (video_t >= 0),
  side            public.side not null default 'own',
  period          smallint,
  clock_s         numeric(8,3),
  own_skaters     smallint,
  opp_skaters     smallint,
  own_goalie      boolean,
  opp_goalie      boolean,
  context_locked  boolean not null default false,
  x_m             numeric(5,2) check (x_m is null or x_m between 0 and 40),
  y_m             numeric(5,2) check (y_m is null or y_m between 0 and 20),
  zone            text check (zone in ('def', 'mid', 'off')),
  attributes      jsonb not null default '{}'::jsonb,
  label           text,
  note            text,
  confidence      real check (confidence is null or confidence between 0 and 1),
  run_id          uuid,
  model_version   text,
  review_status   public.review_status not null default 'approved',
  created_by      uuid default auth.uid(),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
comment on table public.events is 'Videoanalysens taggar. Livestatistiken från matchsidan ligger i games.events.';
create index events_game_idx on public.events (game_id, video_t);
create index events_video_idx on public.events (video_id, video_t);
create index events_type_idx on public.events (event_type_id);
create index events_team_idx on public.events (team_id, created_at desc);

create table public.event_players (
  event_id   uuid not null references public.events (id) on delete cascade,
  player_id  uuid not null references public.players (id) on delete cascade,
  team_id    uuid not null references public.teams (id) on delete cascade,
  role       text not null default 'primary' check (role in ('primary', 'secondary', 'involved', 'goalie')),
  primary key (event_id, player_id, role)
);
create index event_players_player_idx on public.event_players (player_id);
create index event_players_team_idx on public.event_players (team_id);

-- Vilka som var på plan när taggen sattes.
create table public.event_on_ice (
  event_id   uuid not null references public.events (id) on delete cascade,
  player_id  uuid not null references public.players (id) on delete cascade,
  team_id    uuid not null references public.teams (id) on delete cascade,
  side       public.side not null,
  is_goalie  boolean not null default false,
  primary key (event_id, player_id)
);
create index event_on_ice_player_idx on public.event_on_ice (player_id);
create index event_on_ice_team_idx on public.event_on_ice (team_id);

create table public.clips (
  id           uuid primary key default gen_random_uuid(),
  team_id      uuid not null references public.teams (id) on delete cascade,
  game_id      uuid not null references public.games (id) on delete cascade,
  video_id     uuid not null references public.videos (id) on delete cascade,
  event_id     uuid unique references public.events (id) on delete cascade,
  start_s      numeric(10,3) not null check (start_s >= 0),
  end_s        numeric(10,3) not null,
  is_adjusted  boolean not null default false,
  title        text,
  created_at   timestamptz not null default now(),
  check (end_s > start_s)
);
create index clips_video_idx on public.clips (video_id, start_s);
create index clips_game_idx on public.clips (game_id);
create index clips_team_idx on public.clips (team_id);

-- Mappar i objektlagringen som ska raderas (fylls när videor tas bort).
create table public.storage_garbage (
  id          bigserial primary key,
  team_id     uuid not null,
  key_prefix  text not null,
  created_at  timestamptz not null default now()
);
create index storage_garbage_team_idx on public.storage_garbage (team_id);

-- ---------------------------------------------------------------- konsistens

-- Barnrader måste tillhöra samma lag som sin förälder.
create or replace function public.assert_same_team(p_table regclass, p_id uuid, p_team uuid)
returns void language plpgsql stable security definer set search_path = public
as $$
declare v_team uuid;
begin
  if p_id is null then return; end if;
  execute format('select team_id from %s where id = $1', p_table) into v_team using p_id;
  if v_team is distinct from p_team then
    raise exception 'cross-team reference to % %', p_table, p_id using errcode = '42501';
  end if;
end $$;

create or replace function public.trg_check_team_refs()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  case tg_table_name
    when 'game_lines' then perform public.assert_same_team('public.games', new.game_id, new.team_id);
    when 'game_line_members' then
      perform public.assert_same_team('public.game_lines', new.line_id, new.team_id);
      perform public.assert_same_team('public.players', new.player_id, new.team_id);
    when 'videos' then perform public.assert_same_team('public.games', new.game_id, new.team_id);
    when 'jobs' then perform public.assert_same_team('public.videos', new.video_id, new.team_id);
    when 'clock_anchors', 'game_state_changes' then
      perform public.assert_same_team('public.videos', new.video_id, new.team_id);
    when 'line_changes' then
      perform public.assert_same_team('public.videos', new.video_id, new.team_id);
      perform public.assert_same_team('public.game_lines', new.line_id, new.team_id);
    when 'goalie_changes' then
      perform public.assert_same_team('public.videos', new.video_id, new.team_id);
      perform public.assert_same_team('public.players', new.player_id, new.team_id);
    when 'events' then
      perform public.assert_same_team('public.games', new.game_id, new.team_id);
      perform public.assert_same_team('public.videos', new.video_id, new.team_id);
      perform public.assert_same_team('public.event_types', new.event_type_id, new.team_id);
    when 'event_players', 'event_on_ice' then
      perform public.assert_same_team('public.events', new.event_id, new.team_id);
      perform public.assert_same_team('public.players', new.player_id, new.team_id);
    when 'clips' then
      perform public.assert_same_team('public.games', new.game_id, new.team_id);
      perform public.assert_same_team('public.videos', new.video_id, new.team_id);
      perform public.assert_same_team('public.events', new.event_id, new.team_id);
    else null;
  end case;
  return new;
end $$;

do $$
declare t text;
begin
  foreach t in array array['game_lines','game_line_members','videos','jobs','clock_anchors',
                           'line_changes','goalie_changes','game_state_changes','events',
                           'event_players','event_on_ice','clips']
  loop
    execute format('create trigger %I before insert or update on public.%I
                    for each row execute function public.trg_check_team_refs()', t || '_team_refs', t);
  end loop;
end $$;

-- ---------------------------------------------------------------- RLS

alter table public.analysis_settings enable row level security;
create policy analysis_settings_select on public.analysis_settings for select using (public.is_team_member(team_id));
create policy analysis_settings_insert on public.analysis_settings for insert with check (public.is_coach(team_id));
create policy analysis_settings_update on public.analysis_settings for update
  using (public.is_coach(team_id)) with check (public.is_coach(team_id));

do $$
declare t text;
begin
  foreach t in array array['game_lines','game_line_members','videos','clock_anchors','line_changes',
                           'goalie_changes','game_state_changes','event_types','events',
                           'event_players','event_on_ice','clips']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy %I on public.%I for select using (public.is_team_member(team_id))', t || '_select', t);
    execute format('create policy %I on public.%I for insert with check (public.is_coach(team_id))', t || '_insert', t);
    execute format('create policy %I on public.%I for update using (public.is_coach(team_id)) with check (public.is_coach(team_id))', t || '_update', t);
    execute format('create policy %I on public.%I for delete using (public.is_coach(team_id))', t || '_delete', t);
  end loop;
end $$;

-- Jobb: läsbara för medlemmar, skapas och uppdateras bara via RPC.
alter table public.jobs enable row level security;
create policy jobs_select on public.jobs for select using (public.is_team_member(team_id));
revoke all on public.jobs from anon, authenticated;
grant select on public.jobs to authenticated;

alter table public.job_secrets enable row level security;
revoke all on public.job_secrets from anon, authenticated;

alter table public.storage_garbage enable row level security;
revoke all on public.storage_garbage from anon, authenticated;

-- ---------------------------------------------------------------- kontext

create or replace function public.match_time_at(p_video_id uuid, p_t numeric)
returns table (period smallint, clock_s numeric)
language plpgsql stable set search_path = public
as $$
declare
  a public.clock_anchors;
  nxt public.clock_anchors;
  v_len integer;
  v_clock numeric;
begin
  select * into a from public.clock_anchors
   where video_id = p_video_id and video_t <= p_t
   order by video_t desc, created_at desc limit 1;
  if not found then
    return;
  end if;

  select s.period_length_s into v_len
    from public.analysis_settings s where s.team_id = a.team_id;
  v_len := coalesce(v_len, 1200);

  if a.kind = 'period_end' then
    period := a.period; clock_s := a.clock_s;
    return next; return;
  end if;

  v_clock := a.clock_s + (p_t - a.video_t);

  select * into nxt from public.clock_anchors
   where clock_anchors.video_id = p_video_id and clock_anchors.video_t > p_t and clock_anchors.period = a.period
   order by video_t asc limit 1;
  if found then
    v_clock := least(v_clock, greatest(nxt.clock_s, a.clock_s));
  end if;

  period := a.period;
  clock_s := least(v_clock, v_len);
  return next;
end $$;

create or replace function public.game_state_at(p_video_id uuid, p_t numeric)
returns table (own_skaters smallint, opp_skaters smallint, own_goalie boolean, opp_goalie boolean)
language sql stable set search_path = public
as $$
  select * from (
    select g.own_skaters, g.opp_skaters, g.own_goalie, g.opp_goalie
      from public.game_state_changes g
     where g.video_id = p_video_id and g.video_t <= p_t
     order by g.video_t desc, g.created_at desc limit 1
  ) s
  union all
  select 5::smallint, 5::smallint, true, true
   where not exists (
     select 1 from public.game_state_changes g where g.video_id = p_video_id and g.video_t <= p_t
   )
$$;

create or replace function public.on_ice_at(p_video_id uuid, p_t numeric)
returns table (player_id uuid, side public.side, is_goalie boolean)
language sql stable set search_path = public
as $$
  with active_line as (
    select distinct on (lc.side) lc.side, lc.line_id
      from public.line_changes lc
     where lc.video_id = p_video_id and lc.video_t <= p_t
       and lc.review_status in ('approved', 'edited')
     order by lc.side, lc.video_t desc, lc.created_at desc
  ), active_goalie as (
    select distinct on (gc.side) gc.side, gc.player_id
      from public.goalie_changes gc
     where gc.video_id = p_video_id and gc.video_t <= p_t
     order by gc.side, gc.video_t desc, gc.created_at desc
  )
  select lm.player_id, al.side, false
    from active_line al join public.game_line_members lm on lm.line_id = al.line_id
  union
  select ag.player_id, ag.side, true
    from active_goalie ag where ag.player_id is not null
$$;

create or replace function public.zone_for_x(p_x numeric)
returns text language sql immutable set search_path = public
as $$
  select case when p_x is null then null
              when p_x < 40.0 / 3 then 'def'
              when p_x < 80.0 / 3 then 'mid'
              else 'off' end
$$;

create or replace function public.trg_events_context()
returns trigger language plpgsql set search_path = public
as $$
declare mt record; gs record;
begin
  new.updated_at := now();
  if new.x_m is not null then
    new.zone := public.zone_for_x(new.x_m);
  elsif tg_op = 'UPDATE' and old.x_m is not null then
    new.zone := null;
  end if;

  if new.context_locked then
    return new;
  end if;
  if tg_op = 'UPDATE' and new.video_t = old.video_t and new.video_id = old.video_id then
    return new;
  end if;

  select * into mt from public.match_time_at(new.video_id, new.video_t);
  new.period := mt.period;
  new.clock_s := mt.clock_s;

  select * into gs from public.game_state_at(new.video_id, new.video_t);
  new.own_skaters := gs.own_skaters;
  new.opp_skaters := gs.opp_skaters;
  new.own_goalie := gs.own_goalie;
  new.opp_goalie := gs.opp_goalie;
  return new;
end $$;

create trigger events_context before insert or update on public.events
  for each row execute function public.trg_events_context();

create or replace function public.refresh_event_on_ice(p_event_id uuid)
returns void language plpgsql security definer set search_path = public
as $$
declare e public.events;
begin
  select * into e from public.events where id = p_event_id;
  if not found or e.context_locked then return; end if;
  delete from public.event_on_ice where event_id = e.id;
  insert into public.event_on_ice (event_id, player_id, team_id, side, is_goalie)
  select e.id, o.player_id, e.team_id, o.side, bool_or(o.is_goalie)
    from public.on_ice_at(e.video_id, e.video_t) o
   group by o.player_id, o.side;
end $$;

create or replace function public.clip_window(p_event_type_id uuid)
returns table (pre_s numeric, post_s numeric)
language sql stable set search_path = public
as $$
  select coalesce(et.clip_pre_s, s.clip_pre_s, 5), coalesce(et.clip_post_s, s.clip_post_s, 5)
    from public.event_types et
    left join public.analysis_settings s on s.team_id = et.team_id
   where et.id = p_event_type_id
$$;

create or replace function public.clamp_clip(p_video_id uuid, p_start numeric, p_end numeric)
returns table (start_s numeric, end_s numeric)
language plpgsql stable set search_path = public
as $$
declare v_dur numeric;
begin
  select duration_s into v_dur from public.videos where id = p_video_id;
  start_s := greatest(p_start, 0);
  end_s := case when v_dur is null then p_end else least(p_end, v_dur) end;
  if v_dur is not null then
    start_s := least(start_s, greatest(v_dur - 0.1, 0));
  end if;
  if end_s <= start_s then
    end_s := start_s + 0.1;
  end if;
  return next;
end $$;

create or replace function public.trg_events_after()
returns trigger language plpgsql security definer set search_path = public
as $$
declare w record; c record;
begin
  if tg_op = 'INSERT' or new.video_t <> old.video_t or new.video_id <> old.video_id
     or new.context_locked <> old.context_locked then
    perform public.refresh_event_on_ice(new.id);
  end if;

  if tg_op = 'INSERT' then
    select * into w from public.clip_window(new.event_type_id);
    select * into c from public.clamp_clip(new.video_id, new.video_t - w.pre_s, new.video_t + w.post_s);
    insert into public.clips (team_id, game_id, video_id, event_id, start_s, end_s)
    values (new.team_id, new.game_id, new.video_id, new.id, c.start_s, c.end_s);
  elsif new.video_t <> old.video_t or new.event_type_id <> old.event_type_id then
    select * into w from public.clip_window(new.event_type_id);
    select * into c from public.clamp_clip(new.video_id, new.video_t - w.pre_s, new.video_t + w.post_s);
    update public.clips set start_s = c.start_s, end_s = c.end_s, video_id = new.video_id
     where event_id = new.id and not is_adjusted;
  end if;
  return null;
end $$;

create trigger events_after after insert or update on public.events
  for each row execute function public.trg_events_after();

create or replace function public.refresh_video_context(p_video_id uuid)
returns void language plpgsql security definer set search_path = public
as $$
declare r record;
begin
  update public.events e
     set (period, clock_s) = (
           select mt.period, mt.clock_s from public.match_time_at(e.video_id, e.video_t) mt),
         (own_skaters, opp_skaters, own_goalie, opp_goalie) = (
           select gs.own_skaters, gs.opp_skaters, gs.own_goalie, gs.opp_goalie
             from public.game_state_at(e.video_id, e.video_t) gs)
   where e.video_id = p_video_id and not e.context_locked;
  for r in select id from public.events where video_id = p_video_id and not context_locked loop
    perform public.refresh_event_on_ice(r.id);
  end loop;
end $$;

create or replace function public.trg_refresh_video_context()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if tg_op in ('UPDATE', 'DELETE') then
    perform public.refresh_video_context(old.video_id);
  end if;
  if tg_op in ('INSERT', 'UPDATE') and (tg_op = 'INSERT' or new.video_id <> old.video_id) then
    perform public.refresh_video_context(new.video_id);
  end if;
  return null;
end $$;

create trigger line_changes_refresh after insert or update or delete on public.line_changes
  for each row execute function public.trg_refresh_video_context();
create trigger goalie_changes_refresh after insert or update or delete on public.goalie_changes
  for each row execute function public.trg_refresh_video_context();
create trigger game_state_changes_refresh after insert or update or delete on public.game_state_changes
  for each row execute function public.trg_refresh_video_context();
create trigger clock_anchors_refresh after insert or update or delete on public.clock_anchors
  for each row execute function public.trg_refresh_video_context();

create or replace function public.trg_line_members_refresh()
returns trigger language plpgsql security definer set search_path = public
as $$
declare v uuid;
begin
  for v in
    select distinct lc.video_id from public.line_changes lc
     where lc.line_id = coalesce(new.line_id, old.line_id)
  loop
    perform public.refresh_video_context(v);
  end loop;
  return null;
end $$;

create trigger game_line_members_refresh after insert or update or delete on public.game_line_members
  for each row execute function public.trg_line_members_refresh();

create or replace function public.trg_clips_before()
returns trigger language plpgsql set search_path = public
as $$
declare c record;
begin
  select * into c from public.clamp_clip(new.video_id, new.start_s, new.end_s);
  new.start_s := c.start_s;
  new.end_s := c.end_s;
  return new;
end $$;

create trigger clips_before before insert or update on public.clips
  for each row execute function public.trg_clips_before();

create or replace function public.trg_videos_duration()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if new.duration_s is not null and new.duration_s is distinct from old.duration_s then
    update public.clips set end_s = end_s where video_id = new.id;
  end if;
  return null;
end $$;

create trigger videos_duration after update of duration_s on public.videos
  for each row execute function public.trg_videos_duration();

-- Applicera aktuella klippinställningar på klipp som inte justerats för hand.
create or replace function public.reapply_clip_presets(p_team_id uuid, p_event_type_id uuid default null)
returns integer language plpgsql security invoker set search_path = public
as $$
declare n integer;
begin
  update public.clips c
     set start_s = e.video_t - w.pre_s, end_s = e.video_t + w.post_s
    from public.events e, lateral public.clip_window(e.event_type_id) w
   where c.event_id = e.id and c.team_id = p_team_id and not c.is_adjusted
     and (p_event_type_id is null or e.event_type_id = p_event_type_id);
  get diagnostics n = row_count;
  return n;
end $$;

-- ---------------------------------------------------------------- vyer

create or replace view public.v_line_shifts with (security_invoker = true) as
select lc.team_id, lc.video_id, v.game_id, lc.side, lc.line_id, lc.origin,
       lc.video_t as start_t,
       coalesce(lead(lc.video_t) over w, v.duration_s) as end_t
  from public.line_changes lc
  join public.videos v on v.id = lc.video_id
 where lc.review_status in ('approved', 'edited')
window w as (partition by lc.video_id, lc.side order by lc.video_t, lc.created_at);

create or replace view public.v_events with (security_invoker = true) as
select e.*, et.key as type_key, et.name as type_name, et.color as type_color,
       c.id as clip_id, c.start_s as clip_start_s, c.end_s as clip_end_s, c.is_adjusted as clip_adjusted,
       case
         when e.own_skaters is null then null
         when e.own_goalie is false then 'en_own'
         when e.opp_goalie is false then 'en_opp'
         when e.own_skaters > e.opp_skaters then 'pp'
         when e.own_skaters < e.opp_skaters then 'bp'
         else e.own_skaters || 'v' || e.opp_skaters
       end as game_state
  from public.events e
  join public.event_types et on et.id = e.event_type_id
  left join public.clips c on c.event_id = e.id;

-- ---------------------------------------------------------------- standardtaggar

create or replace function public.seed_event_types(p_team_id uuid)
returns void language plpgsql security definer set search_path = public
as $$
begin
  insert into public.event_types
    (team_id, key, name, category, hotkey, color, default_side, asks_side, asks_position,
     player_role_label, attribute_schema, clip_pre_s, clip_post_s, sort)
  values
  (p_team_id, 'shot', 'Skott', 'Skott', 's', '#2563eb', 'own', true, true, 'Skytt',
   '{"fields":[
      {"key":"outcome","label":"Utfall","type":"choice","options":[
        {"value":"goal","label":"Mål"},{"value":"saved","label":"Räddning"},
        {"value":"wide","label":"Utanför"},{"value":"blocked","label":"Blockerat"}]},
      {"key":"shot_type","label":"Skottyp","type":"choice","options":[
        {"value":"slap","label":"Slagskott"},{"value":"wrist","label":"Handledsskott"},
        {"value":"one_timer","label":"Direktskott"},{"value":"drag","label":"Dragskott"},
        {"value":"deflection","label":"Styrning"},{"value":"backhand","label":"Backhand"}]},
      {"key":"situation","label":"Avslutsläge","type":"choice","options":[
        {"value":"breakaway","label":"Friläge"},{"value":"pass","label":"Efter passning"},
        {"value":"rebound","label":"Retur"},{"value":"traffic","label":"I trafik"},
        {"value":"distance","label":"Från distans"}]}]}', 10, 5, 10),
  (p_team_id, 'takeaway', 'Bollvinst', 'Boll', 'v', '#16a34a', 'own', false, true, 'Spelare',
   '{"fields":[
      {"key":"kind","label":"Typ","type":"choice","options":[
        {"value":"interception","label":"Brytning"},{"value":"duel","label":"Närkamp"},
        {"value":"press","label":"Press"},{"value":"loose","label":"Lös boll"}]}]}', null, null, 20),
  (p_team_id, 'turnover', 'Bolltapp', 'Boll', 't', '#dc2626', 'own', false, true, 'Spelare',
   '{"fields":[
      {"key":"forced","label":"Typ","type":"choice","options":[
        {"value":"forced","label":"Forcerat"},{"value":"unforced","label":"Oforcerat"}]}]}', null, null, 30),
  (p_team_id, 'zone_entry', 'Zoninträde', 'Zon', 'z', '#9333ea', 'own', true, true, 'Spelare',
   '{"fields":[
      {"key":"control","label":"Kontroll","type":"choice","options":[
        {"value":"controlled","label":"Kontrollerat"},{"value":"uncontrolled","label":"Okontrollerat"}]},
      {"key":"result","label":"Resultat","type":"choice","options":[
        {"value":"success","label":"Lyckat"},{"value":"fail","label":"Misslyckat"}]}]}', null, null, 40),
  (p_team_id, 'breakout', 'Uppspel', 'Spel', 'u', '#0891b2', 'own', false, true, 'Spelare',
   '{"fields":[
      {"key":"result","label":"Resultat","type":"choice","options":[
        {"value":"success","label":"Lyckat"},{"value":"fail","label":"Misslyckat"}]}]}', null, null, 50),
  (p_team_id, 'counter', 'Kontring', 'Spel', 'k', '#ea580c', 'own', true, false, 'Spelare',
   '{"fields":[]}', 8, 5, 60),
  (p_team_id, 'faceoff', 'Tekning', 'Fast situation', 'f', '#ca8a04', 'own', false, true, 'Spelare',
   '{"fields":[
      {"key":"result","label":"Resultat","type":"choice","options":[
        {"value":"won","label":"Vunnen"},{"value":"lost","label":"Förlorad"}]}]}', 3, 8, 70),
  (p_team_id, 'penalty', 'Utvisning', 'Utvisning', 'x', '#be123c', 'own', true, false, 'Utvisad',
   '{"fields":[
      {"key":"minutes","label":"Minuter","type":"choice","options":[
        {"value":"2","label":"2 min"},{"value":"2+2","label":"2+2 min"},
        {"value":"5","label":"5 min"},{"value":"10","label":"10 min"}]},
      {"key":"reason","label":"Orsak","type":"text"}]}', null, null, 80),
  (p_team_id, 'goalie_action', 'Målvaktsaktion', 'Målvakt', 'm', '#475569', 'own', false, true, 'Målvakt',
   '{"fields":[
      {"key":"kind","label":"Typ","type":"choice","options":[
        {"value":"save","label":"Räddning"},{"value":"throw","label":"Utkast"},
        {"value":"position","label":"Positionering"},{"value":"mistake","label":"Misstag"}]}]}', null, null, 90),
  (p_team_id, 'note', 'Notering', 'Fri', 'n', '#0f766e', 'own', false, false, 'Spelare',
   '{"fields":[],"free_label":true}', null, null, 100)
  on conflict (team_id, key) do nothing;
end $$;

-- Nya lag får analysinställningar och standardtaggar direkt.
create or replace function public.trg_teams_video_analysis()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  insert into public.analysis_settings (team_id) values (new.id) on conflict do nothing;
  perform public.seed_event_types(new.id);
  return null;
end $$;

create trigger teams_video_analysis after insert on public.teams
  for each row execute function public.trg_teams_video_analysis();

-- Befintliga lag.
insert into public.analysis_settings (team_id) select id from public.teams on conflict do nothing;
select public.seed_event_types(id) from public.teams;

-- ---------------------------------------------------------------- jobb-RPC:er

create or replace function public.create_job(p_video_id uuid, p_kind text, p_params jsonb default '{}'::jsonb)
returns table (job_id uuid, token text)
language plpgsql security definer set search_path = public, extensions
as $$
declare v_team uuid; v_token text;
begin
  select team_id into v_team from public.videos where id = p_video_id;
  if v_team is null or not public.is_coach(v_team) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  v_token := encode(gen_random_bytes(32), 'hex');
  insert into public.jobs (team_id, video_id, kind, params)
  values (v_team, p_video_id, p_kind, coalesce(p_params, '{}'::jsonb))
  returning id into job_id;
  insert into public.job_secrets (job_id, token_hash)
  values (job_id, encode(digest(v_token, 'sha256'), 'hex'));
  token := v_token;
  return next;
end $$;

create or replace function public.job_report(
  p_job_id uuid, p_token text, p_status public.job_status,
  p_progress real default null, p_message text default null, p_result jsonb default null)
returns void language plpgsql security definer set search_path = public, extensions
as $$
declare j public.jobs; v_hash text;
begin
  select * into j from public.jobs where id = p_job_id for update;
  select token_hash into v_hash from public.job_secrets where job_id = p_job_id;
  if not found or v_hash is distinct from encode(digest(p_token, 'sha256'), 'hex') then
    raise exception 'invalid job token' using errcode = '42501';
  end if;
  if j.status in ('succeeded', 'failed', 'cancelled') then
    raise exception 'job already finished' using errcode = '55000';
  end if;

  update public.jobs set
    status = p_status,
    progress = coalesce(p_progress, case when p_status = 'succeeded' then 1 else progress end),
    message = coalesce(p_message, message),
    result = coalesce(p_result, result),
    started_at = coalesce(started_at, case when p_status = 'running' then now() end),
    finished_at = case when p_status in ('succeeded', 'failed', 'cancelled') then now() end
  where id = j.id;

  if j.kind = 'transcode' and j.video_id is not null then
    if p_status = 'running' then
      update public.videos set status = 'processing', error = null where id = j.video_id;
    elsif p_status = 'succeeded' then
      update public.videos set
        status = 'ready',
        proxy_key = p_result ->> 'proxy_key',
        poster_key = p_result ->> 'poster_key',
        duration_s = (p_result ->> 'duration_s')::numeric,
        fps = (p_result ->> 'fps')::numeric,
        width = (p_result ->> 'width')::integer,
        height = (p_result ->> 'height')::integer
      where id = j.video_id;
    elsif p_status = 'failed' then
      update public.videos set status = 'failed', error = p_message where id = j.video_id;
    end if;
  end if;
end $$;

-- ---------------------------------------------------------------- lagring

create or replace function public.video_storage_prefix(p_team_id uuid, p_video_id uuid)
returns text language sql immutable set search_path = public
as $$ select 'teams/' || p_team_id || '/videos/' || p_video_id || '/' $$;

create or replace function public.trg_videos_garbage()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if old.original_key is not null or old.proxy_key is not null or old.status <> 'created' then
    insert into public.storage_garbage (team_id, key_prefix)
    values (old.team_id, public.video_storage_prefix(old.team_id, old.id));
  end if;
  return old;
end $$;

create trigger videos_garbage after delete on public.videos
  for each row execute function public.trg_videos_garbage();

create or replace function public.job_auth(p_job_id uuid, p_token text)
returns public.jobs language plpgsql stable security definer set search_path = public, extensions
as $$
declare j public.jobs; v_hash text;
begin
  select * into j from public.jobs where id = p_job_id;
  select token_hash into v_hash from public.job_secrets where job_id = p_job_id;
  if j.id is null or v_hash is distinct from encode(digest(p_token, 'sha256'), 'hex') then
    raise exception 'invalid job token' using errcode = '42501';
  end if;
  if j.finished_at is not null and j.finished_at < now() - interval '1 hour' then
    raise exception 'job token expired' using errcode = '42501';
  end if;
  return j;
end $$;

create or replace function public.job_storage_cleanup(p_job_id uuid, p_token text)
returns table (kind text, video_id uuid, key text)
language plpgsql security definer set search_path = public
as $$
declare j public.jobs; v_keep integer;
begin
  j := public.job_auth(p_job_id, p_token);
  select s.keep_originals into v_keep from public.analysis_settings s where s.team_id = j.team_id;

  if v_keep is not null then
    return query
    with recent as (
      select g.id from public.games g
       where g.team_id = j.team_id
         and exists (select 1 from public.videos x where x.game_id = g.id and x.status = 'ready')
       order by g.date desc, g.created_at desc
       limit v_keep
    )
    select 'original'::text, v.id, v.original_key
      from public.videos v
     where v.team_id = j.team_id and v.status = 'ready' and v.original_key is not null
       and v.proxy_key is not null
       and v.game_id not in (select id from recent);
  end if;

  return query
  select 'prefix'::text, null::uuid, g.key_prefix
    from public.storage_garbage g where g.team_id = j.team_id;
end $$;

create or replace function public.job_storage_cleanup_done(
  p_job_id uuid, p_token text, p_video_ids uuid[], p_prefixes text[])
returns void language plpgsql security definer set search_path = public
as $$
declare j public.jobs;
begin
  j := public.job_auth(p_job_id, p_token);
  update public.videos set original_key = null, original_deleted_at = now()
   where team_id = j.team_id and id = any(coalesce(p_video_ids, '{}'));
  delete from public.storage_garbage
   where team_id = j.team_id and key_prefix = any(coalesce(p_prefixes, '{}'));
end $$;

-- ---------------------------------------------------------------- rättigheter för funktioner

-- Triggerfunktioner och interna hjälpare anropas aldrig via API:t.
revoke execute on function public.trg_check_team_refs() from public, anon, authenticated;
revoke execute on function public.trg_events_context() from public, anon, authenticated;
revoke execute on function public.trg_events_after() from public, anon, authenticated;
revoke execute on function public.trg_refresh_video_context() from public, anon, authenticated;
revoke execute on function public.trg_line_members_refresh() from public, anon, authenticated;
revoke execute on function public.trg_clips_before() from public, anon, authenticated;
revoke execute on function public.trg_videos_duration() from public, anon, authenticated;
revoke execute on function public.trg_videos_garbage() from public, anon, authenticated;
revoke execute on function public.trg_teams_video_analysis() from public, anon, authenticated;
revoke execute on function public.seed_event_types(uuid) from public, anon, authenticated;
revoke execute on function public.refresh_event_on_ice(uuid) from public, anon, authenticated;
revoke execute on function public.refresh_video_context(uuid) from public, anon, authenticated;
revoke execute on function public.assert_same_team(regclass, uuid, uuid) from public, anon, authenticated;
revoke execute on function public.job_auth(uuid, text) from public, anon, authenticated;

-- Inloggade användare.
revoke execute on function public.is_team_member(uuid) from public, anon;
grant execute on function public.is_team_member(uuid) to authenticated;
revoke execute on function public.create_job(uuid, text, jsonb) from public, anon;
grant execute on function public.create_job(uuid, text, jsonb) to authenticated;
revoke execute on function public.reapply_clip_presets(uuid, uuid) from public, anon;
grant execute on function public.reapply_clip_presets(uuid, uuid) to authenticated;

-- Workern autentiserar sig med jobbtoken och använder publika nyckeln.
revoke execute on function public.job_report(uuid, text, public.job_status, real, text, jsonb) from public;
grant execute on function public.job_report(uuid, text, public.job_status, real, text, jsonb) to anon, authenticated;
revoke execute on function public.job_storage_cleanup(uuid, text) from public;
grant execute on function public.job_storage_cleanup(uuid, text) to anon, authenticated;
revoke execute on function public.job_storage_cleanup_done(uuid, text, uuid[], text[]) from public;
grant execute on function public.job_storage_cleanup_done(uuid, text, uuid[], text[]) to anon, authenticated;

-- Realtime för jobbstatus.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.jobs, public.videos;
  end if;
end $$;
