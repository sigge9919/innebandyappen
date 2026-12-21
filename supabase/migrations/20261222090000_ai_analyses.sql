-- AI-analyser av statistiken. Skapas av edge-funktionen ai-analysis (som
-- anropar Claude) och sparas så att de kan läsas igen utan ny kostnad.

create table public.ai_analyses (
  id          uuid primary key default gen_random_uuid(),
  team_id     uuid not null references public.teams (id) on delete cascade,
  scope       text not null check (scope in ('game', 'season', 'player')),
  game_id     uuid references public.games (id) on delete cascade,
  player_id   uuid references public.players (id) on delete cascade,
  season_id   uuid,
  title       text not null,
  question    text,
  content     jsonb not null,
  model       text,
  created_by  uuid default auth.uid(),
  created_at  timestamptz not null default now(),
  check (scope <> 'game' or game_id is not null),
  check (scope <> 'player' or player_id is not null)
);
comment on table public.ai_analyses is 'AI-analyser (Claude) av match-, säsongs- och spelarstatistik.';
create index ai_analyses_lookup_idx on public.ai_analyses (team_id, scope, created_at desc);
create index ai_analyses_game_idx on public.ai_analyses (game_id) where game_id is not null;
create index ai_analyses_player_idx on public.ai_analyses (player_id) where player_id is not null;

-- Match och spelare måste höra till samma lag som analysen.
create or replace function public.trg_ai_analyses_team_refs()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if new.game_id is not null then perform public.assert_same_team('public.games', new.game_id, new.team_id); end if;
  if new.player_id is not null then perform public.assert_same_team('public.players', new.player_id, new.team_id); end if;
  return new;
end $$;
revoke execute on function public.trg_ai_analyses_team_refs() from public, anon, authenticated;

create trigger ai_analyses_team_refs before insert or update on public.ai_analyses
  for each row execute function public.trg_ai_analyses_team_refs();

alter table public.ai_analyses enable row level security;

-- Tränare ser allt. Övriga i laget ser match- och säsongsanalyser, och
-- spelaranalyser bara om det är deras egen spelare.
create policy ai_analyses_select on public.ai_analyses for select to authenticated
  using (
    public.is_coach(team_id)
    or (public.is_team_member(team_id) and scope <> 'player')
    or exists (select 1 from public.players p where p.id = player_id and p.user_id = auth.uid())
  );
create policy ai_analyses_insert on public.ai_analyses for insert to authenticated
  with check (public.is_coach(team_id));
create policy ai_analyses_delete on public.ai_analyses for delete to authenticated
  using (public.is_coach(team_id));

revoke all on public.ai_analyses from anon;
grant select, insert, delete on public.ai_analyses to authenticated;
