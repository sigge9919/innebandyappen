// Bygger det statistikunderlag som skickas till AI-analysen. Underlaget hålls
// kompakt: färdigräknade siffror med namn i stället för id:n och råhändelser.
import type { Player } from "@/types";
import type { EnhancedGame } from "@/types/game";
import {
  calculateLineStats,
  calculatePeriodStats,
  calculatePlayerStatsFromEvents,
  calculateSpecialTeamsStats,
  calculateTeamStats,
} from "@/lib/gameStorage";
import { aggregateGoalieStats, aggregatePlayerStats, getAllSituationStats } from "@/lib/seasonStats";
import { mergeTagStats, zoneStats, type ShotPoint, type VideoTagStats } from "@/lib/video/gameStats";

type P = Pick<Player, "id" | "name" | "jerseyNumber" | "positions">;

const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 1000) / 10 : null);
const isGoalie = (p: P) => p.positions?.includes("Goalkeeper");

function nameOf(players: P[]) {
  const m = new Map(players.map((p) => [p.id, p]));
  return (id: string | undefined) => {
    const p = id ? m.get(id) : undefined;
    return p ? `#${p.jerseyNumber} ${p.name}` : "Okänd";
  };
}

function teamLine(g: EnhancedGame) {
  const h = calculateTeamStats(g.events, "home");
  const o = calculateTeamStats(g.events, "opponent");
  return {
    datum: g.date,
    motståndare: g.opponent,
    plats: g.location === "Home" ? "hemma" : "borta",
    resultat: `${g.ourScore}-${g.opponentScore}`,
    skott_på_mål: `${h.shotsOnGoal}-${o.shotsOnGoal}`,
    skott_totalt: `${h.shotsOnGoal + h.shotsOffGoal + h.shotsBlocked}-${o.shotsOnGoal + o.shotsOffGoal + o.shotsBlocked}`,
    utvisningar: `${(g.penalties ?? []).filter((p) => p.team === "home").length}-${(g.penalties ?? []).filter((p) => p.team === "opponent").length}`,
    statistikkälla: g.statsSource === "video" ? "videotaggning" : "live",
  };
}

function shotZoneSummary(shots: ShotPoint[]) {
  const forOwn = (side: "own" | "opp") => {
    const s = shots.filter((x) => x.side === side);
    const zones = zoneStats(s).filter((z) => z.shots > 0).map((z) => ({
      zon: z.label,
      skott: z.shots,
      andel_procent: Math.round(z.share),
      på_mål: z.onGoal,
      mål: z.goals,
    }));
    return { skott: s.length, utan_position: s.filter((x) => !x.zone).length, zoner: zones };
  };
  return { våra_skott: forOwn("own"), motståndarnas_skott: forOwn("opp") };
}

function tagSummary(t: VideoTagStats, players: P[]) {
  const name = nameOf(players);
  return {
    antal_taggar: t.tagCount,
    taggtyper: t.types.map((x) => ({
      typ: x.name,
      för: x.own,
      emot: x.opp,
      fördelning: x.attrs
        .map((a) => ({
          [a.label]: Object.fromEntries(a.options.filter((o) => o.own + o.opp > 0).map((o) => [o.label, `${o.own} för / ${o.opp} emot`])),
        }))
        .filter((a) => Object.keys(Object.values(a)[0]).length > 0),
    })),
    per_spelare: t.players.map((p) => ({
      spelare: name(p.playerId),
      ...Object.fromEntries(t.types.filter((x) => p.counts[x.key]).map((x) => [x.name, p.counts[x.key]])),
    })),
    skottzoner: shotZoneSummary(t.shots),
  };
}

/** Underlag för en match. */
export function gamePayload(g: EnhancedGame, players: P[]) {
  const name = nameOf(players);
  const squad = players.filter((p) => g.squadPlayerIds.includes(p.id));
  const ps = calculatePlayerStatsFromEvents(g.events, g.penalties ?? [], g.lines, g.squadPlayerIds);
  const manual = new Map((g.playerStats ?? []).map((m) => [m.playerId, m]));
  const special = calculateSpecialTeamsStats(g.events, g.penalties ?? [], "home");
  const goalies = aggregateGoalieStats([g], squad.filter(isGoalie) as Player[]);
  const situations = getAllSituationStats([g])
    .filter((s) => s.home.totalShots + s.opponent.totalShots + s.home.goals + s.opponent.goals > 0)
    .map((s) => ({
      situation: s.situation,
      mål: `${s.home.goals}-${s.opponent.goals}`,
      skott_på_mål: `${s.home.shotsOnGoal}-${s.opponent.shotsOnGoal}`,
      skott_totalt: `${s.home.totalShots}-${s.opponent.totalShots}`,
    }));

  return {
    match: { ...teamLine(g), kategorier: g.categories ?? [] },
    perioder: calculatePeriodStats(g.events).map((p) => ({
      period: p.period,
      mål: `${p.home.goals}-${p.opponent.goals}`,
      skott_på_mål: `${p.home.shotsOnGoal}-${p.opponent.shotsOnGoal}`,
      skott_utanför: `${p.home.shotsOffGoal}-${p.opponent.shotsOffGoal}`,
      blockerade: `${p.home.shotsBlocked}-${p.opponent.shotsBlocked}`,
    })),
    spelsituationer: situations,
    powerplay: { chanser: special.powerPlay.opportunities, mål_för: special.powerPlay.goalsFor, mål_emot: special.powerPlay.goalsAgainst, skott_på_mål: special.powerPlay.shotsOnGoal },
    boxplay: { chanser: special.boxPlay.opportunities, mål_för: special.boxPlay.goalsFor, mål_emot: special.boxPlay.goalsAgainst },
    femmor: calculateLineStats(g.events, g.lines).map((l) => ({
      femma: l.lineName,
      spelare: g.lines.find((x) => x.id === l.lineId)?.playerIds.map(name) ?? [],
      mål_för: l.goalsFor,
      mål_emot: l.goalsAgainst,
      plus_minus: l.plusMinus,
    })),
    mål: g.events.filter((e) => e.type === "goal").map((e) => ({
      lag: e.team === "home" ? "vi" : "de",
      period: e.period,
      situation: e.situation,
      målskytt: e.team === "home" && e.playerId ? name(e.playerId) : undefined,
      assist: e.team === "home" ? (e.assistPlayerIds ?? []).map(name) : undefined,
    })),
    spelare: ps
      .filter((s) => !isGoalie(squad.find((p) => p.id === s.playerId) ?? ({} as P)))
      .map((s) => {
        const m = manual.get(s.playerId);
        return {
          spelare: name(s.playerId),
          mål: s.goals,
          assist: s.assists,
          plus_minus_5mot5: s.plusMinus5v5,
          utvisningsminuter: s.penaltyMinutes,
          skott_på_mål: m?.shotsOnGoal ?? 0,
          skott_utanför: m?.shotsOffGoal ?? 0,
          skott_blockerade: m?.shotsBlocked ?? 0,
          blockerade_motståndarskott: s.shotsBlocked,
        };
      }),
    målvakter: goalies.map((x) => ({
      målvakt: name(x.playerId),
      skott_emot: x.shotsAgainst,
      insläppta: x.goalsAgainst,
      räddningsprocent: Math.round(x.savePercentage * 10) / 10,
    })),
    videotaggar: g.statsSource === "video" && g.videoTagStats ? tagSummary(g.videoTagStats, players) : undefined,
    tränarens_anteckningar: g.notes && (g.notes.whatWorked || g.notes.whatDidnt || g.notes.focusNextWeek)
      ? { fungerade: g.notes.whatWorked, fungerade_inte: g.notes.whatDidnt, fokus_nästa_vecka: g.notes.focusNextWeek }
      : undefined,
  };
}

/** Underlag för flera matcher (säsong eller urval). */
export function seasonPayload(games: EnhancedGame[], players: P[], label: string) {
  const name = nameOf(players);
  const skaters = aggregatePlayerStats(games, players.filter((p) => !isGoalie(p)) as Player[]);
  const goalies = aggregateGoalieStats(games, players.filter(isGoalie) as Player[]);
  const wins = games.filter((g) => g.ourScore > g.opponentScore).length;
  const draws = games.filter((g) => g.ourScore === g.opponentScore).length;
  const gf = games.reduce((a, g) => a + g.ourScore, 0);
  const ga = games.reduce((a, g) => a + g.opponentScore, 0);
  const video = games.filter((g) => g.statsSource === "video" && g.videoTagStats);

  return {
    urval: label,
    matcher: games.length,
    facit: { vinster: wins, oavgjorda: draws, förluster: games.length - wins - draws, mål_för: gf, mål_emot: ga },
    matchlista: [...games].sort((a, b) => a.date.localeCompare(b.date)).map(teamLine),
    spelsituationer: getAllSituationStats(games).map((s) => ({
      situation: s.situation,
      mål: `${s.home.goals}-${s.opponent.goals}`,
      skott_på_mål: `${s.home.shotsOnGoal}-${s.opponent.shotsOnGoal}`,
      skott_totalt: `${s.home.totalShots}-${s.opponent.totalShots}`,
      skottprocent_vi: pct(s.home.goals, s.home.shotsOnGoal),
      chanser: s.opportunities,
    })),
    spelare: skaters.map((s) => ({
      spelare: `#${s.jerseyNumber} ${s.playerName}`,
      position: s.position,
      matcher: s.gamesPlayed,
      mål: s.goals,
      assist: s.assists,
      poäng: s.points,
      plus_minus_5mot5: s.plusMinus5v5,
      utvisningsminuter: s.penaltyMinutes,
      skott_på_mål: s.shotsOnGoal,
      skott_totalt: s.totalShots,
      skottprocent: pct(s.goals, s.shotsOnGoal),
      blockerade_motståndarskott: s.defensiveBlocks,
    })),
    målvakter: goalies.map((x) => ({
      målvakt: name(x.playerId),
      matcher: x.gamesPlayed,
      skott_emot: x.shotsAgainst,
      insläppta: x.goalsAgainst,
      räddningsprocent: Math.round(x.savePercentage * 10) / 10,
    })),
    videotaggar: video.length
      ? { matcher_med_videostatistik: video.length, ...tagSummary(mergeTagStats(video.map((g) => g.videoTagStats!)), players) }
      : undefined,
  };
}

/** Underlag för en spelare, med laget som jämförelse. */
export function playerPayload(player: P, games: EnhancedGame[], players: P[], label: string) {
  const played = games.filter((g) => g.squadPlayerIds.includes(player.id));
  const team = seasonPayload(games, players, label);
  const me = team.spelare.find((s) => s.spelare === `#${player.jerseyNumber} ${player.name}`)
    ?? team.målvakter.find((s) => s.målvakt === `#${player.jerseyNumber} ${player.name}`);

  const perGame = [...played].sort((a, b) => a.date.localeCompare(b.date)).map((g) => {
    const s = calculatePlayerStatsFromEvents(g.events, g.penalties ?? [], g.lines, g.squadPlayerIds).find((x) => x.playerId === player.id);
    const m = (g.playerStats ?? []).find((x) => x.playerId === player.id);
    return {
      datum: g.date,
      motståndare: g.opponent,
      resultat: `${g.ourScore}-${g.opponentScore}`,
      mål: s?.goals ?? 0,
      assist: s?.assists ?? 0,
      plus_minus: s?.plusMinus5v5 ?? 0,
      skott_på_mål: m?.shotsOnGoal ?? 0,
      utvisningsminuter: s?.penaltyMinutes ?? 0,
    };
  });

  const video = played.filter((g) => g.statsSource === "video" && g.videoTagStats);
  let videoTags: unknown;
  if (video.length) {
    const merged = mergeTagStats(video.map((g) => g.videoTagStats!));
    const mine = merged.players.find((p) => p.playerId === player.id);
    videoTags = {
      matcher_med_videostatistik: video.length,
      taggar_som_huvudspelare: mine
        ? Object.fromEntries(merged.types.filter((t) => mine.counts[t.key]).map((t) => [t.name, mine.counts[t.key]]))
        : {},
      assist: mine?.assists ?? 0,
      blockerade_skott: mine?.defensiveBlocks ?? 0,
      skottzoner: shotZoneSummary(merged.shots.filter((s) => s.side === "own" && s.playerId === player.id)).våra_skott,
      lagets_skottzoner: shotZoneSummary(merged.shots).våra_skott,
    };
  }

  return {
    urval: label,
    spelare: { namn: `#${player.jerseyNumber} ${player.name}`, position: player.positions?.join("/") ?? "" },
    säsong: me ?? null,
    match_för_match: perGame,
    videotaggar: videoTags,
    lagets_spelare_som_jämförelse: team.spelare,
    lagets_facit: team.facit,
  };
}
