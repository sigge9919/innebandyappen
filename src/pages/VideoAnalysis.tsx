import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Film, Settings2 } from "lucide-react";
import { AppLayout } from "@/components/layout/AppLayout";
import { db, must } from "@/lib/video/db";
import { gameDate, gameTitle } from "@/lib/video/format";
import type { Video, VideoGame } from "@/lib/video/types";
import { useVideoTeam } from "@/lib/video/useVideoTeam";

const STATUS: Record<Video["status"], string> = {
  created: "Ingen fil",
  uploading: "Laddas upp",
  uploaded: "Väntar på bearbetning",
  processing: "Bearbetas",
  ready: "Klar",
  failed: "Fel",
};

/** Översikt: lagets matcher med video och antal taggar. */
export default function VideoAnalysis() {
  const { team } = useVideoTeam();
  const [games, setGames] = useState<VideoGame[]>([]);
  const [videos, setVideos] = useState<Pick<Video, "id" | "game_id" | "status">[]>([]);
  const [tagCounts, setTagCounts] = useState<Record<string, number>>({});
  const [showAll, setShowAll] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const [g, v, e] = await Promise.all([
        db.from("games").select("id, team_id, date, opponent, location, status, lines").eq("team_id", team.id).order("date", { ascending: false }),
        db.from("videos").select("id, game_id, status").eq("team_id", team.id),
        db.from("events").select("game_id").eq("team_id", team.id),
      ]);
      setGames(must(g) as VideoGame[]);
      setVideos(must(v) as Pick<Video, "id" | "game_id" | "status">[]);
      const counts: Record<string, number> = {};
      for (const row of must(e) as { game_id: string }[]) counts[row.game_id] = (counts[row.game_id] ?? 0) + 1;
      setTagCounts(counts);
    })().catch((err) => setError(err.message));
  }, [team.id]);

  const videosByGame = useMemo(() => {
    const m = new Map<string, Pick<Video, "id" | "game_id" | "status">[]>();
    for (const v of videos) m.set(v.game_id, [...(m.get(v.game_id) ?? []), v]);
    return m;
  }, [videos]);

  const withVideo = games.filter((g) => videosByGame.has(g.id));
  const listed = showAll ? games : withVideo;

  return (
    <AppLayout>
      <div className="page-container max-w-5xl">
        <div className="section-header">
          <div>
            <h1 className="section-title">Videoanalys</h1>
            <p className="mt-1 text-sm text-muted-foreground">
              Ladda upp matchvideo och tagga händelser med kortkommandon. Varje tagg blir automatiskt ett klipp.
            </p>
          </div>
          <Link to="/video/settings" className="va-btn">
            <Settings2 className="h-4 w-4" /> Taggar och klipp
          </Link>
        </div>

        {error && <p className="mb-3 text-sm text-destructive">{error}</p>}

        <div className="mb-3 flex items-center gap-3 text-sm">
          <button className={`va-btn va-btn-sm ${!showAll ? "va-btn-primary" : ""}`} onClick={() => setShowAll(false)}>
            Med video ({withVideo.length})
          </button>
          <button className={`va-btn va-btn-sm ${showAll ? "va-btn-primary" : ""}`} onClick={() => setShowAll(true)}>
            Alla matcher ({games.length})
          </button>
        </div>

        <div className="divide-y divide-border rounded-xl border border-border bg-card">
          {listed.map((g) => {
            const vs = videosByGame.get(g.id) ?? [];
            const ready = vs.filter((v) => v.status === "ready").length;
            return (
              <Link key={g.id} to={`/games/${g.id}/video`} className="flex flex-wrap items-center gap-3 px-4 py-3 hover:bg-accent">
                <Film className="h-4 w-4 text-primary" />
                <span className="font-medium">{gameTitle(g)}</span>
                <span className="text-sm text-muted-foreground">{gameDate(g.date)}</span>
                <span className="ml-auto text-xs text-muted-foreground">
                  {vs.length === 0
                    ? "Ingen video"
                    : vs.length === 1
                      ? STATUS[vs[0].status]
                      : `${ready}/${vs.length} videodelar klara`}
                  {tagCounts[g.id] ? ` · ${tagCounts[g.id]} taggar` : ""}
                </span>
              </Link>
            );
          })}
          {listed.length === 0 && (
            <p className="px-4 py-6 text-sm text-muted-foreground">
              {showAll ? "Laget har inga matcher ännu. Skapa en under Matcher." : "Ingen match har video ännu. Välj \"Alla matcher\" för att lägga till."}
            </p>
          )}
        </div>
      </div>
    </AppLayout>
  );
}
