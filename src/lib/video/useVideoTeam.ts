import { useCallback, useEffect, useState } from "react";
import { useTeam } from "@/contexts/TeamContext";
import { canEditVideo, db } from "./db";
import type { AnalysisSettings } from "./types";

/** Aktivt lag, behörighet och analysinställningar för videoanalysen. */
export function useVideoTeam() {
  const { activeTeam, activeRole } = useTeam();
  const [settings, setSettings] = useState<AnalysisSettings | null>(null);

  const reloadSettings = useCallback(async () => {
    if (!activeTeam) return setSettings(null);
    const { data } = await db.from("analysis_settings").select("*").eq("team_id", activeTeam.id).maybeSingle();
    setSettings((data as AnalysisSettings | null) ?? null);
  }, [activeTeam]);

  useEffect(() => {
    reloadSettings();
  }, [reloadSettings]);

  return {
    team: activeTeam!,
    role: activeRole,
    canEdit: canEditVideo(activeRole),
    settings,
    reloadSettings,
  };
}
