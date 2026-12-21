import { describe, expect, it } from "vitest";
import { gamePayload, playerPayload, seasonPayload } from "@/lib/ai/statsPayload";
import type { EnhancedGame, GameEvent } from "@/types/game";
import type { Player } from "@/types";

const pl = (id: string, n: number, pos = "Forward") =>
  ({ id, name: `Spelare ${id}`, jerseyNumber: n, positions: [pos] }) as unknown as Player;
const players = [pl("a", 10), pl("b", 11), pl("c", 12), pl("gk", 1, "Goalkeeper")];

const ev = (p: Partial<GameEvent>): GameEvent =>
  ({ id: Math.random().toString(), gameId: "g", type: "shot_on_goal", team: "home", period: "1", situation: "5v5", timestamp: 0, ...p }) as GameEvent;

function game(id: string, date: string, our: number, opp: number): EnhancedGame {
  const events: GameEvent[] = [
    ...Array.from({ length: our }, () => ev({ type: "goal", playerId: "a", assistPlayerIds: ["b"], lineId: "L1", onIcePlayerIds: ["a", "b", "c"] })),
    ...Array.from({ length: opp }, () => ev({ type: "goal", team: "opponent", period: "2", lineId: "L1", onIcePlayerIds: ["a", "b", "c"], goalieId: "gk" })),
    ev({ type: "shot_on_goal", team: "opponent", goalieId: "gk" }),
    ev({ type: "shot_off_goal" }),
  ];
  return {
    id, date, opponent: `Lag ${id}`, location: "Home", status: "Finished", ourScore: our, opponentScore: opp,
    squadPlayerIds: ["a", "b", "c", "gk"], lines: [{ id: "L1", name: "Femma 1", type: "5v5", playerIds: ["a", "b", "c"] }],
    startingGoalieId: "gk", currentPeriod: "3", currentSituation: "5v5", events, penalties: [],
    playerStats: [{ playerId: "a", goals: our, assists: 0, shotsOnGoal: our + 1, shotsOffGoal: 1, shotsBlocked: 0, defensiveBlocks: 0, penalties: 0 }],
    notes: { whatWorked: "Bra press", whatDidnt: "", focusNextWeek: "" },
  };
}

const games = [game("1", "2026-11-01", 3, 1), game("2", "2026-11-08", 1, 2)];

describe("AI-underlag", () => {
  it("match: resultat, perioder, mål med namn, femmor och målvakt", () => {
    const p = gamePayload(games[0], players);
    expect(p.match.resultat).toBe("3-1");
    expect(p.match.skott_på_mål).toBe("3-2");
    expect(p.mål[0]).toMatchObject({ lag: "vi", målskytt: "#10 Spelare a", assist: ["#11 Spelare b"] });
    expect(p.femmor[0]).toMatchObject({ femma: "Femma 1", plus_minus: 2 });
    expect(p.spelare.find((s) => s.spelare === "#10 Spelare a")).toMatchObject({ mål: 3, skott_på_mål: 4 });
    expect(p.spelare.some((s) => s.spelare.includes("gk"))).toBe(false);
    expect(p.målvakter[0]).toMatchObject({ skott_emot: 2, insläppta: 1 });
    expect(p.tränarens_anteckningar?.fungerade).toBe("Bra press");
    // Inga interna id:n skickas.
    expect(JSON.stringify(p)).not.toMatch(/"gk"|"L1"/);
  });

  it("säsong: facit, matchlista och spelare", () => {
    const p = seasonPayload(games, players, "Test");
    expect(p.facit).toEqual({ vinster: 1, oavgjorda: 0, förluster: 1, mål_för: 4, mål_emot: 3 });
    expect(p.matchlista.map((m) => m.resultat)).toEqual(["3-1", "1-2"]);
    expect(p.spelare[0]).toMatchObject({ spelare: "#10 Spelare a", mål: 4, matcher: 2, skottprocent: 66.7 });
    expect(JSON.stringify(p).length).toBeLessThan(300_000);
  });

  it("spelare: egen säsong, match för match och laget som jämförelse", () => {
    const p = playerPayload(players[1], games, players, "Test");
    expect(p.säsong).toMatchObject({ assist: 4 });
    expect(p.match_för_match).toHaveLength(2);
    expect(p.lagets_spelare_som_jämförelse.length).toBe(3);
  });
});
