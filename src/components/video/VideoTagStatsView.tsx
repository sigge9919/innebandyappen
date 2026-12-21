import { useMemo, useState } from "react";
import type { Player } from "@/types";
import type { VideoTagStats, VideoTagTypeStat } from "@/lib/video/gameStats";

/**
 * Visar all taggad statistik: per taggtyp (för/emot, med fördelning per val)
 * och per spelare. Används för en match, för säsongen och för en spelare.
 */
export function VideoTagStatsView({
  stats, players, gamesCount, onlyPlayerId,
}: {
  stats: VideoTagStats;
  players: Pick<Player, "id" | "name" | "jerseyNumber">[];
  /** Antal matcher som ingår (visas i säsongsvyn). */
  gamesCount?: number;
  /** Visa bara en spelare (spelarsidan). */
  onlyPlayerId?: string;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const byId = useMemo(() => new Map(players.map((p) => [p.id, p])), [players]);
  const types = stats.types;

  const playerRows = useMemo(
    () =>
      stats.players
        .filter((p) => (onlyPlayerId ? p.playerId === onlyPlayerId : byId.has(p.playerId)))
        .map((p) => ({ ...p, total: Object.values(p.counts).reduce((a, b) => a + b, 0) }))
        .sort((a, b) => b.total - a.total),
    [stats.players, byId, onlyPlayerId],
  );

  if (stats.tagCount === 0) {
    return <p className="text-sm text-muted-foreground">Inga videotaggar ännu.</p>;
  }

  if (onlyPlayerId) {
    const row = playerRows[0];
    if (!row) return <p className="text-sm text-muted-foreground">Spelaren finns inte i några videotaggar.</p>;
    return (
      <div className="space-y-2" data-testid="video-tag-player">
        {gamesCount != null && <p className="text-xs text-muted-foreground">{gamesCount} matcher med videotaggning som statistikkälla.</p>}
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {types.filter((t) => row.counts[t.key]).map((t) => (
            <div key={t.key} className="rounded-md border border-border p-2">
              <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <span className="h-2 w-2 rounded-full" style={{ background: t.color }} />
                {t.name}
              </div>
              <div className="text-xl font-semibold tabular-nums">{row.counts[t.key]}</div>
              <Breakdown type={t} detail={row.detail} />
            </div>
          ))}
          <Stat label="Assist (video)" value={row.assists} />
          <Stat label="Blockerade skott" value={row.defensiveBlocks} />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4" data-testid="video-tag-stats">
      <div className="text-xs text-muted-foreground">
        {stats.tagCount} taggar{gamesCount != null ? ` i ${gamesCount} matcher med videotaggning som statistikkälla` : ""}.
        {stats.shotsWithoutOutcome > 0 && <span className="text-amber-400"> {stats.shotsWithoutOutcome} skott saknar utfall.</span>}
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs text-muted-foreground">
              <th className="py-1 font-normal">Tagg</th>
              <th className="py-1 text-right font-normal">För</th>
              <th className="py-1 text-right font-normal">Emot</th>
              <th className="py-1 text-right font-normal">Andel</th>
            </tr>
          </thead>
          <tbody>
            {types.map((t) => {
              const total = t.own + t.opp;
              const hasAttrs = t.attrs.some((a) => a.options.some((o) => o.own + o.opp > 0));
              return (
                <FragmentRow key={t.key}>
                  <tr
                    className={`border-t border-border ${hasAttrs ? "cursor-pointer hover:bg-accent/40" : ""}`}
                    onClick={() => hasAttrs && setOpen(open === t.key ? null : t.key)}
                  >
                    <td className="py-1.5">
                      <span className="mr-1.5 inline-block h-2 w-2 rounded-full" style={{ background: t.color }} />
                      {t.name}
                      {hasAttrs && <span className="ml-1 text-xs text-muted-foreground">{open === t.key ? "▾" : "▸"}</span>}
                    </td>
                    <td className="py-1.5 text-right tabular-nums">{t.own}</td>
                    <td className="py-1.5 text-right tabular-nums">{t.opp}</td>
                    <td className="py-1.5 text-right tabular-nums text-muted-foreground">
                      {total ? `${Math.round((t.own / total) * 100)} %` : "–"}
                    </td>
                  </tr>
                  {open === t.key && t.attrs.map((a) => (
                    <tr key={a.key} className="text-xs">
                      <td colSpan={4} className="pb-2 pl-5">
                        <div className="text-muted-foreground">{a.label}</div>
                        <div className="mt-0.5 flex flex-wrap gap-x-4 gap-y-0.5">
                          {a.options.filter((o) => o.own + o.opp > 0).map((o) => (
                            <span key={o.value}>
                              {o.label}: <b className="tabular-nums">{o.own}</b>
                              <span className="text-muted-foreground"> / {o.opp} emot</span>
                            </span>
                          ))}
                        </div>
                      </td>
                    </tr>
                  ))}
                </FragmentRow>
              );
            })}
          </tbody>
        </table>
      </div>

      {playerRows.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-muted-foreground">
                <th className="sticky left-0 bg-card py-1 font-normal">Spelare</th>
                {types.map((t) => (
                  <th key={t.key} className="whitespace-nowrap px-1.5 py-1 text-right font-normal" title={t.name}>
                    {t.name}
                  </th>
                ))}
                <th className="whitespace-nowrap px-1.5 py-1 text-right font-normal">Assist</th>
                <th className="whitespace-nowrap px-1.5 py-1 text-right font-normal">Block</th>
              </tr>
            </thead>
            <tbody>
              {playerRows.map((r) => {
                const p = byId.get(r.playerId);
                return (
                  <tr key={r.playerId} className="border-t border-border">
                    <td className="sticky left-0 whitespace-nowrap bg-card py-1.5 pr-2">
                      {p ? `#${p.jerseyNumber} ${p.name}` : "Okänd spelare"}
                    </td>
                    {types.map((t) => (
                      <td key={t.key} className="px-1.5 py-1.5 text-right tabular-nums" title={breakdownText(t, r.detail)}>
                        {r.counts[t.key] ?? <span className="text-muted-foreground">–</span>}
                      </td>
                    ))}
                    <td className="px-1.5 py-1.5 text-right tabular-nums">{r.assists || <span className="text-muted-foreground">–</span>}</td>
                    <td className="px-1.5 py-1.5 text-right tabular-nums">{r.defensiveBlocks || <span className="text-muted-foreground">–</span>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="mt-1 text-xs text-muted-foreground">Håll muspekaren över en siffra för att se fördelningen.</p>
        </div>
      )}
    </div>
  );
}

function FragmentRow({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-md border border-border p-2">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="text-xl font-semibold tabular-nums">{value}</div>
    </div>
  );
}

function breakdownParts(t: VideoTagTypeStat, detail: Record<string, number>): string[] {
  const parts: string[] = [];
  for (const a of t.attrs) {
    for (const o of a.options) {
      const n = detail[`${t.key}.${a.key}.${o.value}`];
      if (n) parts.push(`${o.label} ${n}`);
    }
  }
  return parts;
}

function breakdownText(t: VideoTagTypeStat, detail: Record<string, number>): string | undefined {
  const parts = breakdownParts(t, detail);
  return parts.length ? `${t.name}: ${parts.join(", ")}` : undefined;
}

function Breakdown({ type, detail }: { type: VideoTagTypeStat; detail: Record<string, number> }) {
  const parts = breakdownParts(type, detail);
  if (!parts.length) return null;
  return <div className="mt-0.5 text-xs text-muted-foreground">{parts.join(" · ")}</div>;
}
