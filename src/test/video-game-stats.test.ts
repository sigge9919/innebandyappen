import { describe, expect, it } from "vitest";
import { buildVideoGameStats, matchLine, mergeTagStats, normalizeShot, shotZone, toSituation, zoneStats, type StatTag, type StatTagType } from "@/lib/video/gameStats";
import { withVideoStats, stripVideoOwned } from "@/lib/video/applyVideoStats";
import { aggregateGoalieStats, aggregatePlayerStats, aggregateTeamStats } from "@/lib/seasonStats";
import { calculateLineStats, calculateTeamStats } from "@/lib/gameStorage";
import type { EnhancedGame } from "@/types/game";
import type { Player } from "@/types";

const types: StatTagType[] = [
  {
    key: "shot", name: "Skott", color: "#2563eb", sort: 10,
    attribute_schema: { fields: [{ key: "outcome", label: "Utfall", type: "choice", options: [
      { value: "goal", label: "Mål" }, { value: "saved", label: "Räddning" },
      { value: "wide", label: "Utanför" }, { value: "blocked", label: "Blockerat" },
    ] }] },
  },
  {
    key: "zone_entry", name: "Zoninträde", color: "#9333ea", sort: 40,
    attribute_schema: { fields: [{ key: "result", label: "Resultat", type: "choice", options: [
      { value: "success", label: "Lyckat" }, { value: "fail", label: "Misslyckat" },
    ] }] },
  },
  { key: "penalty", name: "Utvisning", color: "#be123c", sort: 80, attribute_schema: { fields: [] } },
];

const line1 = { id: "L1", name: "Femma 1", type: "5v5" as const, playerIds: ["a", "b", "c", "d", "e"] };
const line2 = { id: "L2", name: "Femma 2", type: "5v5" as const, playerIds: ["f", "g", "h", "i", "j"] };

const onIce = (ids: string[], goalie = "gk") => [
  ...ids.map((id) => ({ player_id: id, side: "own" as const, is_goalie: false })),
  { player_id: goalie, side: "own" as const, is_goalie: true },
];

let n = 0;
function tag(p: Partial<StatTag>): StatTag {
  n++;
  return {
    id: `t${n}`, game_id: "g1", type_key: "shot", side: "own", period: 1,
    own_skaters: 5, opp_skaters: 5, own_goalie: true, opp_goalie: true,
    attributes: {}, video_t: n * 10, players: [], on_ice: [], ...p,
  };
}

const tags: StatTag[] = [
  // Mål av a, assist b och c, 5 mot 5 med femma 1 på plan.
  tag({ attributes: { outcome: "goal" }, players: [{ player_id: "a", role: "primary" }, { player_id: "b", role: "secondary" }, { player_id: "c", role: "secondary" }], on_ice: onIce(["a", "b", "c", "d", "e"]) }),
  // Räddat skott av f i powerplay.
  tag({ attributes: { outcome: "saved" }, own_skaters: 5, opp_skaters: 4, players: [{ player_id: "f", role: "primary" }], on_ice: onIce(["f", "g", "h", "i"]) }),
  // Skott utanför av a, i period 2.
  tag({ period: 2, attributes: { outcome: "wide" }, players: [{ player_id: "a", role: "primary" }] }),
  // Skott utan utfall: räknas inte.
  tag({ attributes: {}, players: [{ player_id: "a", role: "primary" }] }),
  // Motståndarmål mot femma 2, med reservmålvakten gk2 i mål.
  tag({ side: "opp", period: 3, attributes: { outcome: "goal" }, on_ice: onIce(["f", "g", "h", "i", "j"], "gk2") }),
  // Motståndarskott som d blockerar.
  tag({ side: "opp", attributes: { outcome: "blocked" }, players: [{ player_id: "d", role: "involved" }], on_ice: onIce(["a", "b", "c", "d", "e"]) }),
  // Räddning av gk på motståndarskott.
  tag({ side: "opp", attributes: { outcome: "saved" }, on_ice: onIce(["a", "b", "c", "d", "e"]) }),
  // Utvisning på e, 2+2.
  tag({ type_key: "penalty", attributes: { minutes: "2+2" }, players: [{ player_id: "e", role: "primary" }] }),
  // Utvisning motståndare.
  tag({ type_key: "penalty", side: "opp", attributes: { minutes: "2" } }),
  // Zoninträden.
  tag({ type_key: "zone_entry", attributes: { result: "success" }, players: [{ player_id: "b", role: "primary" }] }),
  tag({ type_key: "zone_entry", attributes: { result: "fail" }, players: [{ player_id: "b", role: "primary" }] }),
  tag({ type_key: "zone_entry", side: "opp", attributes: { result: "success" } }),
];

const baseGame: EnhancedGame = {
  id: "g1", date: "2026-12-01", opponent: "IBK Test", location: "Home", status: "Finished",
  ourScore: 7, opponentScore: 0, squadPlayerIds: ["a", "b"], lines: [line1, line2],
  startingGoalieId: "gk", currentPeriod: "3", currentSituation: "5v5",
  events: [{ id: "live1", gameId: "g1", type: "goal", team: "home", period: "1", situation: "5v5", timestamp: 1 }],
  penalties: [], playerStats: [], statsSource: "video",
};

describe("videotaggar som matchstatistik", () => {
  const v = buildVideoGameStats(baseGame, tags, types);

  it("räknar mål, skott och resultat ur skott-taggarna", () => {
    expect(v.ourScore).toBe(1);
    expect(v.opponentScore).toBe(1);
    const home = calculateTeamStats(v.events, "home");
    expect(home).toEqual({ goals: 1, shotsOnGoal: 2, shotsOffGoal: 1, shotsBlocked: 0 });
    const opp = calculateTeamStats(v.events, "opponent");
    expect(opp).toEqual({ goals: 1, shotsOnGoal: 2, shotsOffGoal: 0, shotsBlocked: 1 });
    expect(v.tagStats.shotsWithoutOutcome).toBe(1);
  });

  it("sätter period, spelsituation och kedja", () => {
    const [goal, pp, wide, oppGoal] = v.events;
    expect(goal.situation).toBe("5v5");
    expect(goal.lineId).toBe("L1");
    expect(goal.assistPlayerIds).toEqual(["b", "c"]);
    expect(pp.situation).toBe("5v4");
    expect(wide.period).toBe("2");
    expect(wide.lineId).toBeUndefined();
    expect(oppGoal.period).toBe("3");
    expect(oppGoal.lineId).toBe("L2");
    expect(oppGoal.goalieId).toBe("gk2");
    expect(calculateLineStats(v.events, baseGame.lines).map((l) => [l.lineId, l.plusMinus])).toEqual([["L1", 1], ["L2", -1]]);
  });

  it("utvisningar med minuter", () => {
    expect(v.penalties.map((p) => [p.team, p.duration, p.playerId])).toEqual([["home", 4, "e"], ["opponent", 2, undefined]]);
  });

  it("spelarstatistik per match och i säsongen", () => {
    const g = withVideoStats(baseGame, tags, types);
    expect(g.liveStats?.events).toHaveLength(1);
    expect(g.liveStats?.ourScore).toBe(7);
    expect(g.ourScore).toBe(1);
    // Spelare som bara finns i taggarna räknas in i truppen.
    expect(g.squadPlayerIds).toEqual(expect.arrayContaining(["a", "b", "c", "d", "e", "f"]));

    const players = ["a", "b", "c", "d", "e", "f"].map((id, i) => ({ id, name: id, jerseyNumber: i + 1, positions: ["Forward"] }) as unknown as Player);
    const season = aggregatePlayerStats([g, g], players);
    const a = season.find((s) => s.playerId === "a")!;
    expect(a.gamesPlayed).toBe(2);
    expect(a.goals).toBe(2);
    expect(a.shotsOnGoal).toBe(2);
    expect(a.shotsOffGoal).toBe(2);
    expect(a.plusMinus5v5).toBe(2);
    expect(season.find((s) => s.playerId === "b")!.assists).toBe(2);
    expect(season.find((s) => s.playerId === "d")!.defensiveBlocks).toBe(2);
    expect(season.find((s) => s.playerId === "e")!.penaltyMinutes).toBe(8);
    expect(season.find((s) => s.playerId === "f")!.shotsOnGoal).toBe(2);

    expect(aggregateTeamStats([g], "home").goals).toBe(1);
    expect(aggregateTeamStats([g], "home", "5v4").shotsOnGoal).toBe(1);

    const goalies = aggregateGoalieStats([g], [
      { id: "gk", name: "gk", jerseyNumber: 1 } as Player,
      { id: "gk2", name: "gk2", jerseyNumber: 30 } as Player,
    ]);
    expect(goalies.find((x) => x.playerId === "gk")).toMatchObject({ gamesPlayed: 1, shotsAgainst: 1, goalsAgainst: 0 });
    expect(goalies.find((x) => x.playerId === "gk2")).toMatchObject({ gamesPlayed: 1, shotsAgainst: 1, goalsAgainst: 1 });
  });

  it("alla taggtyper per lag och spelare", () => {
    const ze = v.tagStats.types.find((t) => t.key === "zone_entry")!;
    expect([ze.own, ze.opp]).toEqual([2, 1]);
    expect(ze.attrs[0].options.find((o) => o.value === "success")).toMatchObject({ own: 1, opp: 1 });
    const b = v.tagStats.players.find((p) => p.playerId === "b")!;
    expect(b.counts.zone_entry).toBe(2);
    expect(b.detail["zone_entry.result.success"]).toBe(1);
    expect(b.assists).toBe(1);
    expect(v.tagStats.types.map((t) => t.key)).toEqual(["shot", "zone_entry", "penalty"]);

    const merged = mergeTagStats([v.tagStats, v.tagStats]);
    expect(merged.tagCount).toBe(tags.length * 2);
    expect(merged.types.find((t) => t.key === "zone_entry")!.own).toBe(4);
    expect(merged.players.find((p) => p.playerId === "b")!.counts.zone_entry).toBe(4);
    // Sammanslagningen ändrar inte originalet.
    expect(v.tagStats.players.find((p) => p.playerId === "b")!.counts.zone_entry).toBe(2);
  });

  it("livedatan skyddas mot att skrivas över", () => {
    expect(stripVideoOwned({ events: [], ourScore: 1, notes: { whatWorked: "x", whatDidnt: "", focusNextWeek: "" } }))
      .toEqual({ notes: { whatWorked: "x", whatDidnt: "", focusNextWeek: "" } });
  });

  it("hjälpfunktioner", () => {
    expect(toSituation({ own_skaters: 6, opp_skaters: 5, own_goalie: false, opp_goalie: true })).toBe("6v5");
    expect(toSituation({ own_skaters: 5, opp_skaters: 5, own_goalie: true, opp_goalie: false })).toBe("5v6");
    expect(toSituation({ own_skaters: 4, opp_skaters: 5, own_goalie: true, opp_goalie: true })).toBe("4v5");
    expect(toSituation({ own_skaters: null, opp_skaters: null, own_goalie: null, opp_goalie: null })).toBe("5v5");
    expect(matchLine(["a", "f"], [line1, line2])).toBeUndefined();
    expect(matchLine(["a", "b", "f"], [line1, line2])).toBe("L1");
  });

  it("skottpositioner, spegling och zoner", () => {
    expect(shotZone(35, 10)).toBe("goal_area");
    expect(shotZone(30, 12)).toBe("slot");
    expect(shotZone(30, 2)).toBe("left_wing");
    expect(shotZone(30, 18)).toBe("right_wing");
    expect(shotZone(24, 10)).toBe("high_slot");
    expect(shotZone(24, 1)).toBe("left_point");
    expect(shotZone(24, 19)).toBe("right_point");
    expect(shotZone(38, 10)).toBe("behind");
    expect(shotZone(10, 10)).toBe("own_half");
    // Motståndarskott vid vårt mål blir ett skott från slottet, spegelvänt.
    expect(normalizeShot(9, 8, "opp")).toEqual({ x: 31, y: 12 });

    const positioned: StatTag[] = [
      tag({ attributes: { outcome: "goal" }, x_m: 35, y_m: 10, players: [{ player_id: "a", role: "primary" }] }),
      tag({ attributes: { outcome: "saved" }, x_m: 30, y_m: 10 }),
      tag({ attributes: { outcome: "wide" }, x_m: 30, y_m: 11 }),
      tag({ attributes: {}, x_m: 24, y_m: 10 }),
      tag({ attributes: { outcome: "blocked" } }),
      tag({ side: "opp", attributes: { outcome: "goal" }, x_m: 5, y_m: 10 }),
    ];
    const s = buildVideoGameStats(baseGame, positioned, types).tagStats;
    expect(s.shots).toHaveLength(6);
    expect(s.shots[0]).toMatchObject({ outcome: "goal", playerId: "a", zone: "goal_area" });
    expect(s.shots[3].outcome).toBeNull();
    expect(s.shots[4].zone).toBeUndefined();
    expect(s.shots[5]).toMatchObject({ side: "opp", x: 35, y: 10, zone: "goal_area" });

    const own = zoneStats(s.shots.filter((x) => x.side === "own"));
    const slot = own.find((z) => z.key === "slot")!;
    expect(slot).toMatchObject({ shots: 2, onGoal: 1, goals: 0, share: 50 });
    expect(own.find((z) => z.key === "goal_area")).toMatchObject({ shots: 1, goals: 1, goalPct: 100, share: 25 });
    expect(mergeTagStats([s, s]).shots).toHaveLength(12);
  });
});
