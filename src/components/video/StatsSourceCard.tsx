import { useEffect, useMemo, useState } from "react";
import { Film, Radio } from "lucide-react";
import { toast } from "sonner";
import type { EnhancedGame } from "@/types/game";
import { calculateTeamStats } from "@/lib/gameStorage";
import { buildVideoGameStats, type StatTag, type StatTagType } from "@/lib/video/gameStats";
import { loadStatTags, loadStatTagTypes } from "@/lib/video/applyVideoStats";

type Numbers = { goals: number; against: number; sog: number; off: number; blocked: number; penalties: number };

function numbers(g: Pick<EnhancedGame, "events" | "penalties">): Numbers {
  const home = calculateTeamStats(g.events, "home");
  const opp = calculateTeamStats(g.events, "opponent");
  return {
    goals: home.goals,
    against: opp.goals,
    sog: home.shotsOnGoal,
    off: home.shotsOffGoal,
    blocked: home.shotsBlocked,
    penalties: (g.penalties ?? []).filter((p) => p.team === "home").length,
  };
}

/**
 * Väljer om matchens statistik ska komma från livestatistiken eller från
 * videotaggningen, och visar båda sida vid sida så att tränaren kan jämföra.
 */
export function StatsSourceCard({
  game, teamId, canEdit, onChange,
}: {
  game: EnhancedGame;
  teamId: string;
  canEdit: boolean;
  onChange: (source: "live" | "video") => Promise<void>;
}) {
  const [preview, setPreview] = useState<{ tags: StatTag[]; types: StatTagType[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const isVideo = game.statsSource === "video";

  // I liveläge behövs taggarna för jämförelsen; i videoläge finns de redan i matchen.
  useEffect(() => {
    if (isVideo) return;
    let cancelled = false;
    Promise.all([loadStatTags([game.id]), loadStatTagTypes(teamId)])
      .then(([tags, types]) => !cancelled && setPreview({ tags, types }))
      .catch(() => !cancelled && setPreview({ tags: [], types: [] }));
    return () => { cancelled = true; };
  }, [game.id, teamId, isVideo]);

  const { live, video, tagCount, noOutcome } = useMemo(() => {
    const liveSrc = isVideo && game.liveStats ? game.liveStats : game;
    const v = isVideo
      ? { events: game.events, penalties: game.penalties, tagStats: game.videoTagStats }
      : preview
        ? buildVideoGameStats(game, preview.tags, preview.types)
        : null;
    return {
      live: numbers({ events: liveSrc.events, penalties: liveSrc.penalties }),
      video: v ? numbers({ events: v.events, penalties: v.penalties }) : null,
      tagCount: v?.tagStats?.tagCount ?? 0,
      noOutcome: v?.tagStats?.shotsWithoutOutcome ?? 0,
    };
  }, [game, preview, isVideo]);

  const change = async (source: "live" | "video") => {
    if (source === game.statsSource || busy) return;
    setBusy(true);
    try {
      await onChange(source);
      toast.success(source === "video"
        ? "Matchens statistik kommer nu från videotaggningen"
        : "Matchens statistik kommer nu från livestatistiken");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Kunde inte byta statistikkälla");
    } finally {
      setBusy(false);
    }
  };

  const rows: [string, keyof Numbers][] = [
    ["Mål för", "goals"],
    ["Mål emot", "against"],
    ["Skott på mål", "sog"],
    ["Skott utanför", "off"],
    ["Skott blockerade", "blocked"],
    ["Utvisningar (vi)", "penalties"],
  ];

  return (
    <section className="va-card space-y-3" data-testid="stats-source">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-semibold">Statistikkälla</h2>
          <p className="text-xs text-muted-foreground">
            Välj om matchens statistik – och därmed lag- och spelarstatistiken – ska komma från det som
            skrevs in under matchen eller från videotaggningen. Livestatistiken sparas och kan alltid väljas igen.
          </p>
        </div>
        <div className="flex gap-1" role="radiogroup" aria-label="Statistikkälla">
          <SourceButton active={!isVideo} disabled={!canEdit || busy} onClick={() => change("live")} icon={<Radio className="h-4 w-4" />}>
            Livestatistik
          </SourceButton>
          <SourceButton active={isVideo} disabled={!canEdit || busy} onClick={() => change("video")} icon={<Film className="h-4 w-4" />}>
            Videotaggning
          </SourceButton>
        </div>
      </div>

      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-xs text-muted-foreground">
            <th className="py-1 font-normal" />
            <th className={`py-1 text-right font-normal ${!isVideo ? "text-primary" : ""}`}>Live</th>
            <th className={`py-1 text-right font-normal ${isVideo ? "text-primary" : ""}`}>Video</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([label, k]) => (
            <tr key={k} className="border-t border-border">
              <td className="py-1">{label}</td>
              <td className={`py-1 text-right tabular-nums ${!isVideo ? "font-semibold" : "text-muted-foreground"}`}>{live[k]}</td>
              <td className={`py-1 text-right tabular-nums ${isVideo ? "font-semibold" : "text-muted-foreground"}`}>{video ? video[k] : "…"}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <p className="text-xs text-muted-foreground">
        {tagCount} taggar i videon.
        {noOutcome > 0 && <span className="text-amber-400"> {noOutcome} skott saknar utfall och räknas inte.</span>}
        {" "}Mål, skott, assist, blockeringar och utvisningar räknas från taggar av typen Skott och Utvisning.
        Övriga taggar (bollvinster, zoninträden m.m.) visas under Videotaggar i match- och säsongsstatistiken.
      </p>
    </section>
  );
}

function SourceButton({ active, disabled, onClick, icon, children }: {
  active: boolean; disabled: boolean; onClick: () => void; icon: React.ReactNode; children: React.ReactNode;
}) {
  return (
    <button
      role="radio"
      aria-checked={active}
      disabled={disabled && !active}
      onClick={onClick}
      className={`flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-sm ${
        active ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card hover:bg-accent disabled:opacity-50"
      }`}
    >
      {icon}
      {children}
    </button>
  );
}
