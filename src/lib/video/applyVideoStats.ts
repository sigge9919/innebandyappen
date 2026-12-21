import type { EnhancedGame } from "@/types/game";
import { db, must } from "./db";
import { buildVideoGameStats, type StatTag, type StatTagType } from "./gameStats";

/** Fält som ersätts av videotaggningen och därför aldrig får sparas över livedatan. */
export const VIDEO_OWNED_FIELDS = ["events", "penalties", "playerStats", "ourScore", "opponentScore"] as const;

export async function loadStatTagTypes(teamId: string): Promise<StatTagType[]> {
  return must(
    await db.from("event_types").select("key, name, color, sort, attribute_schema").eq("team_id", teamId).order("sort"),
  ) as StatTagType[];
}

export async function loadStatTags(gameIds: string[]): Promise<StatTag[]> {
  if (gameIds.length === 0) return [];
  const data = must(await db.rpc("video_stat_tags", { p_game_ids: gameIds }));
  return (data ?? []) as StatTag[];
}

/**
 * Byter ut statistiken i de matcher som har valt videotaggning som källa.
 * Livestatistiken sparas i liveStats så att den kan visas och återställas.
 * Om taggarna inte går att hämta visas livestatistiken som vanligt.
 */
export async function applyVideoStats(games: EnhancedGame[], teamId: string): Promise<EnhancedGame[]> {
  const videoGames = games.filter((g) => g.statsSource === "video");
  if (videoGames.length === 0) return games;
  try {
    const [tags, types] = await Promise.all([loadStatTags(videoGames.map((g) => g.id)), loadStatTagTypes(teamId)]);
    const byGame = new Map<string, StatTag[]>();
    for (const t of tags) {
      const list = byGame.get(t.game_id);
      if (list) list.push(t);
      else byGame.set(t.game_id, [t]);
    }
    return games.map((g) => (g.statsSource === "video" ? withVideoStats(g, byGame.get(g.id) ?? [], types) : g));
  } catch (e) {
    console.error("Kunde inte hämta videostatistik", e);
    return games;
  }
}

export function withVideoStats(g: EnhancedGame, tags: StatTag[], types: StatTagType[]): EnhancedGame {
  const v = buildVideoGameStats(g, tags, types);
  return {
    ...g,
    liveStats: {
      events: g.events,
      penalties: g.penalties,
      playerStats: g.playerStats,
      ourScore: g.ourScore,
      opponentScore: g.opponentScore,
      squadPlayerIds: g.squadPlayerIds,
    },
    events: v.events,
    penalties: v.penalties,
    playerStats: v.playerStats,
    ourScore: v.ourScore,
    opponentScore: v.opponentScore,
    squadPlayerIds: v.squadPlayerIds,
    videoTagStats: v.tagStats,
  };
}

/** Tar bort fält som ägs av videotaggningen ur en uppdatering. */
export function stripVideoOwned<T extends Partial<EnhancedGame>>(updates: T): T {
  const r = { ...updates };
  for (const k of VIDEO_OWNED_FIELDS) delete r[k];
  return r;
}
