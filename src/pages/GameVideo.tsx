import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { AppLayout } from "@/components/layout/AppLayout";
import { LinesEditor } from "@/components/video/LinesEditor";
import { VideoCard } from "@/components/video/VideoCard";
import { VIDEO_API_URL } from "@/lib/video/api";
import { db, must } from "@/lib/video/db";
import { gameDate, gameTitle } from "@/lib/video/format";
import type { Video, VideoGame } from "@/lib/video/types";
import { useVideoTeam } from "@/lib/video/useVideoTeam";
import { useGameDetail } from "@/hooks/useEnhancedGames";
import { StatsSourceCard } from "@/components/video/StatsSourceCard";

const SOURCES: { value: Video["source_type"]; label: string }[] = [
  { value: "unknown", label: "Vet ej" },
  { value: "fixed", label: "Fast översiktskamera" },
  { value: "auto_cam", label: "AI-kamera (Veo/Pixellot)" },
  { value: "broadcast", label: "TV-sändning / stream" },
];

/** Videoanalys för en match: videofiler och femmor. */
export default function GameVideo() {
  const { gameId = "" } = useParams<{ gameId: string }>();
  const { team, canEdit } = useVideoTeam();
  const [game, setGame] = useState<VideoGame | null>(null);
  const [videos, setVideos] = useState<Video[]>([]);
  const [source, setSource] = useState<Video["source_type"]>("unknown");
  const [error, setError] = useState<string | null>(null);
  const stats = useGameDetail(gameId);

  const load = useCallback(async () => {
    const [g, v] = await Promise.all([
      db.from("games").select("id, team_id, date, opponent, location, status, lines").eq("id", gameId).maybeSingle(),
      db.from("videos").select("*").eq("game_id", gameId).order("part_index"),
    ]);
    setGame(must(g) as VideoGame | null);
    setVideos(must(v) as Video[]);
  }, [gameId]);

  useEffect(() => {
    load().catch((e) => setError(e.message));
  }, [load]);

  async function addVideo() {
    setError(null);
    const res = await db.from("videos").insert({
      team_id: team.id,
      game_id: gameId,
      part_index: videos.length + 1,
      source_type: source,
      title: videos.length === 0 ? "Hela matchen" : `Del ${videos.length + 1}`,
    });
    if (res.error) setError(res.error.message);
    load();
  }

  async function removeVideo(v: Video) {
    if (!confirm(`Ta bort ${v.title ?? "videon"} med alla taggar och klipp? Det går inte att ångra.`)) return;
    const res = await db.from("videos").delete().eq("id", v.id);
    if (res.error) setError(res.error.message);
    load();
  }

  return (
    <AppLayout>
      <div className="page-container max-w-5xl space-y-8">
        <div>
          <div className="flex flex-wrap gap-3 text-sm">
            <Link to="/video" className="text-primary hover:underline">← Videoanalys</Link>
            <Link to={`/games/${gameId}`} className="text-muted-foreground hover:text-foreground">Till matchen</Link>
          </div>
          {game ? (
            <div className="mt-1 flex flex-wrap items-baseline gap-3">
              <h1 className="section-title">{gameTitle(game)}</h1>
              <span className="text-sm text-muted-foreground">{gameDate(game.date)}</span>
            </div>
          ) : (
            <p className="mt-2 text-sm text-muted-foreground">{error ?? "Laddar…"}</p>
          )}
          {game && error && <p className="mt-2 text-sm text-destructive">{error}</p>}
        </div>

        {!VIDEO_API_URL && (
          <p className="rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm text-warning">
            Videotjänsten är inte kopplad ännu (VITE_VIDEO_API_URL saknas), så uppladdning och uppspelning fungerar inte.
            Femmor och taggtyper går att förbereda ändå.
          </p>
        )}

        {game && (
          <>
            <section>
              <h2 className="text-lg font-semibold">Video</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Ladda upp hela matchen som en fil, eller en fil per period. Videon görs om till ett format som går snabbt att spola i.
              </p>
              <div className="mt-3 space-y-3">
                {videos.map((v) => (
                  <div key={v.id}>
                    <VideoCard video={v} gameId={game.id} canEdit={canEdit} onChange={load} />
                    {canEdit && (
                      <div className="mt-1 text-right">
                        <button className="text-xs text-muted-foreground hover:text-destructive" onClick={() => removeVideo(v)}>
                          Ta bort video
                        </button>
                      </div>
                    )}
                  </div>
                ))}
                {videos.length === 0 && <p className="text-sm text-muted-foreground">Ingen video tillagd ännu.</p>}
              </div>
              {canEdit && (
                <div className="mt-3 flex flex-wrap items-end gap-2">
                  <div>
                    <label className="va-label" htmlFor="source">Videokälla</label>
                    <select id="source" className="va-input" value={source} onChange={(e) => setSource(e.target.value as Video["source_type"])}>
                      {SOURCES.map((s) => (
                        <option key={s.value} value={s.value}>{s.label}</option>
                      ))}
                    </select>
                  </div>
                  <button className="va-btn" onClick={addVideo}>
                    {videos.length === 0 ? "Lägg till video" : "Lägg till ytterligare videodel"}
                  </button>
                </div>
              )}
            </section>

            {stats.game && (
              <StatsSourceCard game={stats.game} teamId={team.id} canEdit={canEdit} onChange={stats.setStatsSource} />
            )}

            <section>
              <h2 className="text-lg font-semibold">Femmor</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Ange femmorna för matchen. Vid taggning trycker du femmans siffra när den går in. Då fylls vilka som var på plan i automatiskt.
              </p>
              <LinesEditor teamId={team.id} game={game} canEdit={canEdit} />
            </section>
          </>
        )}
      </div>
    </AppLayout>
  );
}
