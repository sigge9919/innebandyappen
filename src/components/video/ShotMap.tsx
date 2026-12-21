import { useMemo, useState } from "react";
import type { Player } from "@/types";
import { Rink } from "./Rink";
import { SHOT_ZONES, ZONE_GEOMETRY as G, zoneStats, type ShotOutcome, type ShotPoint, type ShotZone } from "@/lib/video/gameStats";

const OUTCOME_STYLE: Record<ShotOutcome | "none", { label: string; color: string }> = {
  goal: { label: "Mål", color: "#16a34a" },
  saved: { label: "Räddning", color: "#2563eb" },
  wide: { label: "Utanför", color: "#94a3b8" },
  blocked: { label: "Blockerat", color: "#f97316" },
  none: { label: "Utan utfall", color: "#e11d48" },
};

/** Zonernas rektanglar i normaliserade koordinater (anfall åt höger). */
const ZONE_RECTS: Record<ShotZone, { x: number; y: number; w: number; h: number }[]> = {
  own_half: [{ x: 0, y: 0, w: G.centre, h: 20 }],
  behind: [{ x: G.goalLine, y: 0, w: 40 - G.goalLine, h: 20 }],
  goal_area: [{ x: G.goalAreaX, y: 10 - G.goalAreaHalfW, w: G.goalLine - G.goalAreaX, h: G.goalAreaHalfW * 2 }],
  slot: [
    { x: G.nearX, y: 10 - G.nearHalfW, w: G.goalAreaX - G.nearX, h: G.nearHalfW * 2 },
    { x: G.goalAreaX, y: 10 - G.nearHalfW, w: G.goalLine - G.goalAreaX, h: G.nearHalfW - G.goalAreaHalfW },
    { x: G.goalAreaX, y: 10 + G.goalAreaHalfW, w: G.goalLine - G.goalAreaX, h: G.nearHalfW - G.goalAreaHalfW },
  ],
  left_wing: [{ x: G.nearX, y: 0, w: G.goalLine - G.nearX, h: 10 - G.nearHalfW }],
  right_wing: [{ x: G.nearX, y: 10 + G.nearHalfW, w: G.goalLine - G.nearX, h: 10 - G.nearHalfW }],
  high_slot: [{ x: G.centre, y: 10 - G.farHalfW, w: G.nearX - G.centre, h: G.farHalfW * 2 }],
  left_point: [{ x: G.centre, y: 0, w: G.nearX - G.centre, h: 10 - G.farHalfW }],
  right_point: [{ x: G.centre, y: 10 + G.farHalfW, w: G.nearX - G.centre, h: 10 - G.farHalfW }],
};

/** Var procenttalet för en zon skrivs ut. */
const LABEL_AT: Record<ShotZone, { x: number; y: number }> = {
  own_half: { x: 10, y: 10 },
  behind: { x: 38.25, y: 4 },
  goal_area: { x: 34.8, y: 10 },
  slot: { x: 30.5, y: 10 },
  left_wing: { x: 32, y: 3 },
  right_wing: { x: 32, y: 17 },
  high_slot: { x: 24, y: 10 },
  left_point: { x: 24, y: 2.5 },
  right_point: { x: 24, y: 17.5 },
};

/**
 * Skottkarta: var skotten togs, färgade efter utfall, med andel skott och
 * målprocent per zon. Motståndarnas skott speglas så att alla anfaller åt höger.
 */
export function ShotMap({
  shots, players, fixedPlayerId, defaultSide = "own",
}: {
  shots: ShotPoint[];
  players: Pick<Player, "id" | "name" | "jerseyNumber">[];
  /** Visa bara en spelares skott (spelarsidan). */
  fixedPlayerId?: string;
  defaultSide?: "own" | "opp";
}) {
  const [side, setSide] = useState<"own" | "opp">(fixedPlayerId ? "own" : defaultSide);
  const [playerId, setPlayerId] = useState<string>("");
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [hover, setHover] = useState<ShotZone | null>(null);

  const pid = fixedPlayerId ?? playerId;
  const filtered = useMemo(
    () => shots.filter((s) => s.side === side && (!pid || (side === "own" && s.playerId === pid))),
    [shots, side, pid],
  );
  const visible = filtered.filter((s) => !hidden.has(s.outcome ?? "none"));
  const placed = visible.filter((s) => s.x != null && s.y != null);
  const zones = useMemo(() => zoneStats(visible), [visible]);
  const zoneByKey = new Map(zones.map((z) => [z.key, z]));
  const maxShare = Math.max(1, ...zones.map((z) => z.share));
  const shooters = useMemo(() => {
    const ids = new Set(shots.filter((s) => s.side === "own" && s.playerId).map((s) => s.playerId!));
    return players.filter((p) => ids.has(p.id)).sort((a, b) => a.jerseyNumber - b.jerseyNumber);
  }, [shots, players]);

  const toggle = (k: string) =>
    setHidden((h) => {
      const n = new Set(h);
      if (n.has(k)) n.delete(k);
      else n.add(k);
      return n;
    });

  if (shots.length === 0) return <p className="text-sm text-muted-foreground">Inga skott taggade.</p>;

  const missing = visible.length - placed.length;

  return (
    <div className="space-y-3" data-testid="shot-map">
      <div className="flex flex-wrap items-center gap-2">
        {!fixedPlayerId && (
          <>
            <div className="flex gap-1">
              {(["own", "opp"] as const).map((s) => (
                <button
                  key={s}
                  onClick={() => { setSide(s); setPlayerId(""); }}
                  className={`rounded-md border px-2.5 py-1 text-xs ${side === s ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card hover:bg-accent"}`}
                >
                  {s === "own" ? "Våra skott" : "Motståndarnas skott"}
                </button>
              ))}
            </div>
            {side === "own" && shooters.length > 0 && (
              <select className="va-input w-auto py-1 text-xs" value={playerId} onChange={(e) => setPlayerId(e.target.value)} aria-label="Spelare">
                <option value="">Alla spelare</option>
                {shooters.map((p) => (
                  <option key={p.id} value={p.id}>#{p.jerseyNumber} {p.name}</option>
                ))}
              </select>
            )}
          </>
        )}
        <div className="flex flex-wrap gap-1">
          {(Object.keys(OUTCOME_STYLE) as (keyof typeof OUTCOME_STYLE)[]).map((k) => {
            const n = filtered.filter((s) => (s.outcome ?? "none") === k).length;
            if (!n) return null;
            return (
              <button
                key={k}
                onClick={() => toggle(k)}
                className={`flex items-center gap-1 rounded-full border border-border px-2 py-0.5 text-xs ${hidden.has(k) ? "opacity-40" : ""}`}
                title="Visa/dölj"
              >
                <span className="h-2.5 w-2.5 rounded-full" style={{ background: OUTCOME_STYLE[k].color }} />
                {OUTCOME_STYLE[k].label} {n}
              </button>
            );
          })}
        </div>
      </div>

      <Rink
        className="w-full rounded border border-border"
        showZones={false}
        viewBox={placed.some((s) => s.zone === "own_half") ? undefined : "19.5 -0.5 21 21"}
      >
        {SHOT_ZONES.map(({ key }) => {
          const z = zoneByKey.get(key)!;
          const active = hover === key;
          return (
            <g key={key} onMouseEnter={() => setHover(key)} onMouseLeave={() => setHover(null)}>
              {ZONE_RECTS[key].map((r, i) => (
                <rect
                  key={i}
                  {...{ x: r.x, y: r.y, width: r.w, height: r.h }}
                  fill="#f59e0b"
                  opacity={active ? 0.28 : (z.share / maxShare) * 0.18}
                  stroke="#94a3b8"
                  strokeWidth={0.04}
                  strokeDasharray="0.3 0.3"
                />
              ))}
            </g>
          );
        })}
        {placed.map((s) => (
          <circle
            key={s.id}
            cx={s.x}
            cy={s.y}
            r={s.outcome === "goal" ? 0.55 : 0.42}
            fill={OUTCOME_STYLE[s.outcome ?? "none"].color}
            stroke={s.outcome === "goal" ? "#052e16" : "#ffffff"}
            strokeWidth={0.08}
            opacity={0.9}
          >
            <title>
              {OUTCOME_STYLE[s.outcome ?? "none"].label}
              {s.playerId ? ` – ${players.find((p) => p.id === s.playerId)?.name ?? ""}` : ""}
            </title>
          </circle>
        ))}
        {SHOT_ZONES.map(({ key }) => {
          const z = zoneByKey.get(key)!;
          return z.shots > 0 ? (
            <text key={key} x={LABEL_AT[key].x} y={LABEL_AT[key].y} fontSize={0.95} textAnchor="middle" dominantBaseline="middle" fill="#334155" fontWeight={600} pointerEvents="none" stroke="#f8fafc" strokeWidth={0.25} paintOrder="stroke">
              {Math.round(z.share)}%
            </text>
          ) : null;
        })}
      </Rink>
      <p className="text-xs text-muted-foreground">
        Anfall åt höger{side === "opp" ? " (motståndarnas skott är spegelvända)" : ""}. Procent = andel av skotten med position.
        {missing > 0 && ` ${missing} skott saknar position och visas bara i totalen.`}
      </p>

      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs text-muted-foreground">
              <th className="py-1 font-normal">Zon</th>
              <th className="py-1 text-right font-normal">Skott</th>
              <th className="py-1 text-right font-normal">Andel</th>
              <th className="py-1 text-right font-normal">På mål</th>
              <th className="py-1 text-right font-normal">Mål</th>
              <th className="py-1 text-right font-normal">Mål %</th>
            </tr>
          </thead>
          <tbody>
            {zones.filter((z) => z.shots > 0).map((z) => (
              <tr
                key={z.key}
                className={`border-t border-border ${hover === z.key ? "bg-accent/40" : ""}`}
                onMouseEnter={() => setHover(z.key)}
                onMouseLeave={() => setHover(null)}
              >
                <td className="py-1">{z.label}</td>
                <td className="py-1 text-right tabular-nums">{z.shots}</td>
                <td className="py-1 text-right tabular-nums">{Math.round(z.share)} %</td>
                <td className="py-1 text-right tabular-nums">{z.onGoal}</td>
                <td className="py-1 text-right tabular-nums">{z.goals}</td>
                <td className="py-1 text-right tabular-nums">{Math.round(z.goalPct)} %</td>
              </tr>
            ))}
            <tr className="border-t border-border font-semibold">
              <td className="py-1">Totalt</td>
              <td className="py-1 text-right tabular-nums">{visible.length}</td>
              <td />
              <td className="py-1 text-right tabular-nums">{visible.filter((s) => s.outcome === "goal" || s.outcome === "saved").length}</td>
              <td className="py-1 text-right tabular-nums">{visible.filter((s) => s.outcome === "goal").length}</td>
              <td className="py-1 text-right tabular-nums">
                {visible.length ? Math.round((visible.filter((s) => s.outcome === "goal").length / visible.length) * 100) : 0} %
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}
