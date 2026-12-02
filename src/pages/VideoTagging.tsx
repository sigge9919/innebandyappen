import { useParams } from "react-router-dom";
import { Workspace } from "@/components/video/Workspace";

/** Taggning i helskärm (utan sidomeny, för att ge videon plats). */
export default function VideoTagging() {
  const { gameId = "", videoId = "" } = useParams<{ gameId: string; videoId: string }>();
  return <Workspace gameId={gameId} videoId={videoId} />;
}
