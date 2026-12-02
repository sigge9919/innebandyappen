import { useCallback, useEffect, useState } from "react";
import { db, must } from "@/lib/video/db";
import type { Line, VideoGame, VideoPlayer } from "@/lib/video/types";

const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9"];

/**
 * Femmor för videoanalysen av en match. Vid taggning trycker tränaren femmans
 * siffra när den går in, och då fylls vilka som var på plan i automatiskt.
 * Femmorna kan hämtas från matchens kedjor i FloorballTactix eller kopieras
 * från senaste analyserade match.
 */
export function LinesEditor({ teamId, game, canEdit }: { teamId: string; game: VideoGame; canEdit: boolean }) {
  const [lines, setLines] = useState<Line[]>([]);
  const [players, setPlayers] = useState<VideoPlayer[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const [l, p] = await Promise.all([
      db.from("game_lines").select("*, game_line_members(player_id, slot)").eq("game_id", game.id).eq("side", "own").order("sort"),
      db.from("players").select("id, team_id, name, jersey_number, positions, status")
        .eq("team_id", teamId).neq("status", "Archived").order("jersey_number"),
    ]);
    setLines(must(l) as Line[]);
    setPlayers(must(p) as VideoPlayer[]);
  }, [teamId, game.id]);

  useEffect(() => {
    load().catch((e) => setError(e.message));
  }, [load]);

  const run = async (fn: () => PromiseLike<{ error: { message: string } | null }>) => {
    setError(null);
    const r = await fn();
    if (r.error) setError(r.error.message);
    await load();
  };

  const usedKeys = new Set(lines.map((l) => l.hotkey));
  const nextKey = KEYS.find((k) => !usedKeys.has(k)) ?? null;

  async function addLine() {
    await run(() =>
      db.from("game_lines").insert({
        team_id: teamId, game_id: game.id, side: "own",
        name: nextKey ? `Femma ${nextKey}` : "Ny femma", hotkey: nextKey, sort: lines.length,
      }),
    );
  }

  async function createLines(src: { name: string; hotkey: string | null; playerIds: string[] }[]) {
    const known = new Set(players.map((p) => p.id));
    for (const [i, l] of src.entries()) {
      const created = must(
        await db.from("game_lines").insert({
          team_id: teamId, game_id: game.id, side: "own", name: l.name, hotkey: l.hotkey, sort: lines.length + i,
        }).select("id").single(),
      ) as { id: string };
      const members = l.playerIds.filter((id) => known.has(id))
        .map((player_id) => ({ line_id: created.id, player_id, team_id: teamId }));
      if (members.length) must(await db.from("game_line_members").insert(members));
    }
  }

  async function withBusy(fn: () => Promise<void>) {
    setError(null);
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
      await load();
    }
  }

  /** Kedjorna som är satta på matchsidan (games.lines) blir femmor med siffertangent. */
  const gameChains = (game.lines ?? []).filter((l) => l.playerIds?.length);
  const importFromGame = () =>
    withBusy(() =>
      createLines(gameChains.map((l, i) => ({ name: l.name, hotkey: KEYS[i] ?? null, playerIds: l.playerIds }))),
    );

  const copyFromPrevious = () =>
    withBusy(async () => {
      const prev = must(
        await db.from("game_lines").select("game_id, games!inner(date)").eq("team_id", teamId).eq("side", "own")
          .neq("game_id", game.id).order("games(date)", { ascending: false }).limit(1),
      ) as { game_id: string }[];
      if (!prev.length) throw new Error("Hittade ingen tidigare match med femmor.");
      const src = must(
        await db.from("game_lines").select("*, game_line_members(player_id, slot)")
          .eq("game_id", prev[0].game_id).eq("side", "own").order("sort"),
      ) as Line[];
      await createLines(src.map((l) => ({
        name: l.name, hotkey: l.hotkey, playerIds: (l.game_line_members ?? []).map((m) => m.player_id),
      })));
    });

  async function toggleMember(line: Line, playerId: string) {
    const isIn = line.game_line_members?.some((m) => m.player_id === playerId);
    await run(() =>
      isIn
        ? db.from("game_line_members").delete().eq("line_id", line.id).eq("player_id", playerId)
        : db.from("game_line_members").insert({ line_id: line.id, player_id: playerId, team_id: teamId }),
    );
  }

  return (
    <div className="mt-3 space-y-3">
      {lines.map((line) => (
        <div key={line.id} className="va-card" data-testid="line-card">
          <div className="flex flex-wrap items-center gap-2">
            <input
              className="va-input w-44"
              defaultValue={line.name}
              disabled={!canEdit}
              aria-label="Femmans namn"
              onBlur={(e) => e.target.value !== line.name && run(() => db.from("game_lines").update({ name: e.target.value }).eq("id", line.id))}
            />
            <label className="text-sm text-muted-foreground" htmlFor={`hk-${line.id}`}>Tangent</label>
            <select
              id={`hk-${line.id}`}
              className="va-input w-16"
              value={line.hotkey ?? ""}
              disabled={!canEdit}
              onChange={(e) => run(() => db.from("game_lines").update({ hotkey: e.target.value || null }).eq("id", line.id))}
            >
              <option value="">–</option>
              {KEYS.map((k) => (
                <option key={k} value={k} disabled={usedKeys.has(k) && k !== line.hotkey}>{k}</option>
              ))}
            </select>
            <span className="text-xs text-muted-foreground">{line.game_line_members?.length ?? 0} spelare</span>
            {canEdit && (
              <button
                className="va-btn va-btn-sm va-btn-danger ml-auto"
                onClick={() => confirm(`Ta bort ${line.name}?`) && run(() => db.from("game_lines").delete().eq("id", line.id))}
              >
                Ta bort
              </button>
            )}
          </div>
          <div className="mt-3 flex flex-wrap gap-1.5">
            {players.map((p) => {
              const isIn = line.game_line_members?.some((m) => m.player_id === p.id);
              return (
                <button
                  key={p.id}
                  disabled={!canEdit}
                  onClick={() => toggleMember(line, p.id)}
                  className={`rounded-full border px-2.5 py-1 text-xs ${isIn ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card text-foreground hover:bg-accent"}`}
                >
                  {p.jersey_number != null ? `#${p.jersey_number} ` : ""}{p.name}
                </button>
              );
            })}
            {players.length === 0 && <span className="text-sm text-muted-foreground">Lägg till spelare under Lag först.</span>}
          </div>
        </div>
      ))}
      {canEdit && (
        <div className="flex flex-wrap gap-2">
          <button className="va-btn" onClick={addLine} disabled={busy}>Lägg till femma</button>
          {lines.length === 0 && gameChains.length > 0 && (
            <button className="va-btn va-btn-primary" onClick={importFromGame} disabled={busy}>
              Hämta matchens kedjor ({gameChains.length})
            </button>
          )}
          {lines.length === 0 && (
            <button className="va-btn" onClick={copyFromPrevious} disabled={busy}>Kopiera från senaste match</button>
          )}
        </div>
      )}
      {error && <p className="text-sm text-destructive">{error}</p>}
    </div>
  );
}
