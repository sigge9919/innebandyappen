// Omvandlar videotaggar till samma format som livestatistiken (EnhancedGame),
// så att match-, lag- och spelarstatistik fungerar oavsett källa.
import type {
  EnhancedGame,
  GameEvent,
  GameLine,
  GameSituation,
  PenaltyEvent,
  Period,
  PlayerGameStats,
  EventType as LiveEventType,
} from "@/types/game";

export type StatsSource = "live" | "video";

/** En tagg som den kommer från RPC:n video_stat_tags. */
export interface StatTag {
  id: string;
  game_id: string;
  type_key: string;
  side: "own" | "opp";
  period: number | null;
  own_skaters: number | null;
  opp_skaters: number | null;
  own_goalie: boolean | null;
  opp_goalie: boolean | null;
  attributes: Record<string, string> | null;
  video_t: number;
  players: { player_id: string; role: "primary" | "secondary" | "involved" | "goalie" }[];
  on_ice: { player_id: string; side: "own" | "opp"; is_goalie: boolean }[];
}

/** Taggtyp med det som behövs för att visa statistik. */
export interface StatTagType {
  key: string;
  name: string;
  color: string;
  sort: number;
  attribute_schema: {
    fields?: { key: string; label: string; type: string; options?: { value: string; label: string }[] }[];
  } | null;
}

export interface VideoTagTypeStat {
  key: string;
  name: string;
  color: string;
  own: number;
  opp: number;
  /** Fördelning per val-attribut, t.ex. zoninträde → resultat → lyckat. */
  attrs: { key: string; label: string; options: { value: string; label: string; own: number; opp: number }[] }[];
}

export interface VideoTagPlayerStat {
  playerId: string;
  /** Antal taggar där spelaren är huvudspelare, per taggtyp. */
  counts: Record<string, number>;
  /** Antal per taggtyp, attribut och val: `${typ}.${attribut}.${val}`. */
  detail: Record<string, number>;
  assists: number;
  defensiveBlocks: number;
}

export interface VideoTagStats {
  tagCount: number;
  types: VideoTagTypeStat[];
  players: VideoTagPlayerStat[];
  /** Skott utan utfall räknas inte in i skottstatistiken. */
  shotsWithoutOutcome: number;
}

/** Det som ersätter livestatistiken när matchen använder videotaggning. */
export interface VideoGameStats {
  events: GameEvent[];
  penalties: PenaltyEvent[];
  playerStats: PlayerGameStats[];
  ourScore: number;
  opponentScore: number;
  squadPlayerIds: string[];
  tagStats: VideoTagStats;
}

const SHOT_OUTCOME: Record<string, LiveEventType> = {
  goal: "goal",
  saved: "shot_on_goal",
  wide: "shot_off_goal",
  blocked: "shot_blocked",
};

const PENALTY_MINUTES: Record<string, number> = { "2": 2, "2+2": 4, "5": 5, "10": 10 };

export function toPeriod(p: number | null): Period {
  if (p == null || p <= 1) return "1";
  if (p === 2) return "2";
  if (p === 3) return "3";
  return "OT";
}

export function toSituation(t: Pick<StatTag, "own_skaters" | "opp_skaters" | "own_goalie" | "opp_goalie">): GameSituation {
  if (t.own_goalie === false) return "6v5";
  if (t.opp_goalie === false) return "5v6";
  if (t.own_skaters == null || t.opp_skaters == null) return "5v5";
  if (t.own_skaters > t.opp_skaters) return "5v4";
  if (t.own_skaters < t.opp_skaters) return "4v5";
  return "5v5";
}

/** Kedjan i matchuppställningen som bäst motsvarar spelarna på plan. */
export function matchLine(onIceIds: string[], lines: GameLine[]): string | undefined {
  if (onIceIds.length === 0) return undefined;
  const set = new Set(onIceIds);
  let best: string | undefined;
  let bestScore = 0;
  let tie = false;
  for (const l of lines) {
    const score = l.playerIds.filter((id) => set.has(id)).length;
    if (score > bestScore) {
      best = l.id;
      bestScore = score;
      tie = false;
    } else if (score === bestScore && score > 0) {
      tie = true;
    }
  }
  return bestScore >= 2 && !tie ? best : undefined;
}

// Ett id som inte finns bland kedjorna: +/- räknas ändå via spelarna på plan,
// men taggen hamnar inte på fel kedja i kedjestatistiken.
const NO_LINE = "video";

export function buildVideoGameStats(
  game: Pick<EnhancedGame, "id" | "lines" | "squadPlayerIds">,
  tags: StatTag[],
  types: StatTagType[],
): VideoGameStats {
  const events: GameEvent[] = [];
  const penalties: PenaltyEvent[] = [];
  const players = new Map<string, PlayerGameStats>();
  const squad = new Set(game.squadPlayerIds);
  let ourScore = 0;
  let opponentScore = 0;

  const ps = (id: string) => {
    squad.add(id);
    let s = players.get(id);
    if (!s) {
      s = { playerId: id, goals: 0, assists: 0, shotsOnGoal: 0, shotsOffGoal: 0, shotsBlocked: 0, defensiveBlocks: 0, penalties: 0 };
      players.set(id, s);
    }
    return s;
  };

  const tagStats = summarizeTags(tags, types);

  for (const t of [...tags].sort((a, b) => a.video_t - b.video_t)) {
    const own = t.side === "own";
    const team = own ? "home" : "opponent";
    const primary = t.players.find((p) => p.role === "primary")?.player_id;
    const ownOnIce = t.on_ice.filter((o) => o.side === "own");
    ownOnIce.forEach((o) => squad.add(o.player_id));
    const onIceIds = ownOnIce.filter((o) => !o.is_goalie).map((o) => o.player_id);
    const goalieId = ownOnIce.find((o) => o.is_goalie)?.player_id;
    const period = toPeriod(t.period);
    const timestamp = Math.round(t.video_t * 1000);

    if (t.type_key === "shot") {
      const type = SHOT_OUTCOME[t.attributes?.outcome ?? ""];
      if (!type) continue;
      const situation = toSituation(t);
      const assists = own ? t.players.filter((p) => p.role === "secondary").map((p) => p.player_id).slice(0, 2) : [];
      const blocker = !own && type === "shot_blocked" ? t.players.find((p) => p.role === "involved")?.player_id : undefined;
      events.push({
        id: t.id,
        gameId: game.id,
        type,
        team,
        period,
        situation,
        lineId: onIceIds.length ? matchLine(onIceIds, game.lines) ?? NO_LINE : undefined,
        playerId: own ? primary : undefined,
        assistPlayerIds: type === "goal" && assists.length ? assists : undefined,
        blockedByPlayerId: blocker,
        onIcePlayerIds: onIceIds.length ? onIceIds : undefined,
        goalieId,
        timestamp,
      });
      if (type === "goal") {
        if (own) ourScore++;
        else opponentScore++;
      }
      if (own && primary) {
        const s = ps(primary);
        if (type === "goal") s.goals++;
        if (type === "goal" || type === "shot_on_goal") s.shotsOnGoal++;
        if (type === "shot_off_goal") s.shotsOffGoal++;
        if (type === "shot_blocked") s.shotsBlocked++;
      }
      if (type === "goal") assists.forEach((id) => ps(id).assists++);
      if (blocker) ps(blocker).defensiveBlocks++;
    } else if (t.type_key === "penalty") {
      penalties.push({
        id: t.id,
        gameId: game.id,
        team,
        period,
        playerId: own ? primary : undefined,
        duration: PENALTY_MINUTES[t.attributes?.minutes ?? ""] ?? 2,
        timestamp,
      });
      if (own && primary) ps(primary).penalties++;
    }
  }

  for (const p of tagStats.players) squad.add(p.playerId);

  return {
    events,
    penalties,
    playerStats: [...players.values()],
    ourScore,
    opponentScore,
    squadPlayerIds: [...squad],
    tagStats,
  };
}

/** Räknar alla taggtyper, för oss och mot oss, och per spelare. */
export function summarizeTags(tags: StatTag[], types: StatTagType[]): VideoTagStats {
  const byKey = new Map(types.map((t) => [t.key, t]));
  const typeStats = new Map<string, VideoTagTypeStat>();
  const players = new Map<string, VideoTagPlayerStat>();
  let shotsWithoutOutcome = 0;

  const player = (id: string) => {
    let p = players.get(id);
    if (!p) {
      p = { playerId: id, counts: {}, detail: {}, assists: 0, defensiveBlocks: 0 };
      players.set(id, p);
    }
    return p;
  };

  for (const t of tags) {
    const def = byKey.get(t.type_key);
    let ts = typeStats.get(t.type_key);
    if (!ts) {
      const fields = (def?.attribute_schema?.fields ?? []).filter((f) => f.type === "choice");
      ts = {
        key: t.type_key,
        name: def?.name ?? t.type_key,
        color: def?.color ?? "#64748b",
        own: 0,
        opp: 0,
        attrs: fields.map((f) => ({
          key: f.key,
          label: f.label,
          options: (f.options ?? []).map((o) => ({ value: o.value, label: o.label, own: 0, opp: 0 })),
        })),
      };
      typeStats.set(t.type_key, ts);
    }
    const own = t.side === "own";
    if (own) ts.own++;
    else ts.opp++;
    for (const a of ts.attrs) {
      const v = t.attributes?.[a.key];
      const opt = a.options.find((o) => o.value === v);
      if (opt) {
        if (own) opt.own++;
        else opt.opp++;
      }
    }
    if (t.type_key === "shot" && !SHOT_OUTCOME[t.attributes?.outcome ?? ""]) shotsWithoutOutcome++;

    // Spelare finns bara för vårt lag; för motståndarnas taggar är det
    // t.ex. vår blockerare (involved) som räknas.
    const primary = own ? t.players.find((p) => p.role === "primary")?.player_id : undefined;
    if (primary) {
      const p = player(primary);
      p.counts[t.type_key] = (p.counts[t.type_key] ?? 0) + 1;
      for (const [k, v] of Object.entries(t.attributes ?? {})) {
        if (typeof v !== "string" || !v) continue;
        const dk = `${t.type_key}.${k}.${v}`;
        p.detail[dk] = (p.detail[dk] ?? 0) + 1;
      }
    }
    if (own && t.type_key === "shot" && t.attributes?.outcome === "goal") {
      t.players.filter((x) => x.role === "secondary").slice(0, 2).forEach((x) => player(x.player_id).assists++);
    }
    if (!own && t.type_key === "shot" && t.attributes?.outcome === "blocked") {
      const b = t.players.find((x) => x.role === "involved")?.player_id;
      if (b) player(b).defensiveBlocks++;
    }
  }

  const order = (k: string) => byKey.get(k)?.sort ?? 999;
  return {
    tagCount: tags.length,
    types: [...typeStats.values()].sort((a, b) => order(a.key) - order(b.key)),
    players: [...players.values()],
    shotsWithoutOutcome,
  };
}

/** Slår ihop taggstatistik från flera matcher. */
export function mergeTagStats(list: VideoTagStats[]): VideoTagStats {
  const types = new Map<string, VideoTagTypeStat>();
  const players = new Map<string, VideoTagPlayerStat>();
  let tagCount = 0;
  let shotsWithoutOutcome = 0;
  for (const s of list) {
    tagCount += s.tagCount;
    shotsWithoutOutcome += s.shotsWithoutOutcome;
    for (const t of s.types) {
      const cur = types.get(t.key);
      if (!cur) {
        types.set(t.key, structuredClone(t));
        continue;
      }
      cur.own += t.own;
      cur.opp += t.opp;
      for (const a of t.attrs) {
        const ca = cur.attrs.find((x) => x.key === a.key);
        if (!ca) {
          cur.attrs.push(structuredClone(a));
          continue;
        }
        for (const o of a.options) {
          const co = ca.options.find((x) => x.value === o.value);
          if (co) {
            co.own += o.own;
            co.opp += o.opp;
          } else ca.options.push({ ...o });
        }
      }
    }
    for (const p of s.players) {
      const cur = players.get(p.playerId);
      if (!cur) {
        players.set(p.playerId, structuredClone(p));
        continue;
      }
      cur.assists += p.assists;
      cur.defensiveBlocks += p.defensiveBlocks;
      for (const [k, v] of Object.entries(p.counts)) cur.counts[k] = (cur.counts[k] ?? 0) + v;
      for (const [k, v] of Object.entries(p.detail)) cur.detail[k] = (cur.detail[k] ?? 0) + v;
    }
  }
  return { tagCount, types: [...types.values()], players: [...players.values()], shotsWithoutOutcome };
}
