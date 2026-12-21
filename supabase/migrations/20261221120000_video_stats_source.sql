-- Valbar statistikkälla per match.
-- 'live'  = statistiken som skrevs in under matchen (games.events m.fl.).
-- 'video' = statistiken räknas fram ur videotaggarna. Livestatistiken ligger
--           kvar orörd och används igen om man byter tillbaka.

alter table public.games
  add column if not exists stats_source text not null default 'live'
  check (stats_source in ('live', 'video'));

comment on column public.games.stats_source is
  'Varifrån matchens statistik hämtas: live (inmatad under matchen) eller video (taggad i videoanalysen).';

-- Alla godkända taggar för en eller flera matcher, med spelare och vilka som
-- var på plan, som ett enda JSON-värde (ingen radgräns i API:t).
-- security invoker: lagets vanliga RLS gäller.
create or replace function public.video_stat_tags(p_game_ids uuid[])
returns jsonb
language sql stable security invoker set search_path = public
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', e.id,
    'game_id', e.game_id,
    'type_key', et.key,
    'side', e.side,
    'period', e.period,
    'own_skaters', e.own_skaters,
    'opp_skaters', e.opp_skaters,
    'own_goalie', e.own_goalie,
    'opp_goalie', e.opp_goalie,
    'attributes', e.attributes,
    'video_t', e.video_t,
    'players', coalesce((
      select jsonb_agg(jsonb_build_object('player_id', p.player_id, 'role', p.role))
        from public.event_players p where p.event_id = e.id), '[]'::jsonb),
    'on_ice', coalesce((
      select jsonb_agg(jsonb_build_object('player_id', o.player_id, 'side', o.side, 'is_goalie', o.is_goalie))
        from public.event_on_ice o where o.event_id = e.id), '[]'::jsonb)
  ) order by e.game_id, e.video_t), '[]'::jsonb)
  from public.events e
  join public.event_types et on et.id = e.event_type_id
  where e.game_id = any(p_game_ids)
    and e.review_status in ('approved', 'edited');
$$;

revoke execute on function public.video_stat_tags(uuid[]) from public, anon;
grant execute on function public.video_stat_tags(uuid[]) to authenticated;
