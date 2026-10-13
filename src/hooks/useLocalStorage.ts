import { useCallback } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Player, TrainingSession, Drill, Play, IndividualDevelopmentPlan, TestResult, PlayerRPERating, PersonalTraining } from '@/types';
import { supabase } from '@/integrations/supabase/client';
import { useTeam } from '@/contexts/TeamContext';

// Initialize storage - no-op for cloud
export function initializeStorage() {}

export function usePlayers() {
  const { activeTeam } = useTeam();
  const queryClient = useQueryClient();
  const queryKey = ['players', activeTeam?.id] as const;

  const { data: players = [], isLoading } = useQuery({
    queryKey,
    queryFn: async () => {
      const { data } = await supabase.from('players').select('*').eq('team_id', activeTeam!.id);
      return (data ?? []).map(dbToPlayer);
    },
    enabled: !!activeTeam,
  });

  const refresh = useCallback(() => queryClient.invalidateQueries({ queryKey }), [queryClient, queryKey]);

  const addPlayer = useCallback(async (player: Player) => {
    if (!activeTeam) return;
    await supabase.from('players').insert(playerToDb(player, activeTeam.id));
    refresh();
  }, [activeTeam, refresh]);

  const updatePlayer = useCallback(async (id: string, updates: Partial<Player>) => {
    await supabase.from('players').update(playerUpdatesToDb(updates)).eq('id', id);
    refresh();
  }, [refresh]);

  const deletePlayer = useCallback(async (id: string) => {
    await supabase.from('players').delete().eq('id', id);
    refresh();
  }, [refresh]);

  return { players, isLoading, addPlayer, updatePlayer, deletePlayer, refresh };
}

export function useGames() {
  const { activeTeam } = useTeam();
  const queryClient = useQueryClient();
  const queryKey = ['games', activeTeam?.id] as const;

  const { data: games = [], isLoading } = useQuery({
    queryKey,
    queryFn: async () => {
      const { data } = await supabase.from('games').select('*').eq('team_id', activeTeam!.id);
      return data ?? [];
    },
    enabled: !!activeTeam,
  });

  const refresh = useCallback(() => queryClient.invalidateQueries({ queryKey }), [queryClient, queryKey]);

  const addGame = useCallback(async (game: any) => {
    if (!activeTeam) return;
    await supabase.from('games').insert({ ...game, team_id: activeTeam.id });
    refresh();
  }, [activeTeam, refresh]);

  const updateGame = useCallback(async (id: string, updates: any) => {
    await supabase.from('games').update(updates).eq('id', id);
    refresh();
  }, [refresh]);

  const deleteGame = useCallback(async (id: string) => {
    await supabase.from('games').delete().eq('id', id);
    refresh();
  }, [refresh]);

  return { games, isLoading, addGame, updateGame, deleteGame, refresh };
}

export function useTrainingSessions(seasonId?: string | null) {
  const { activeTeam, selectedSeasonId: ctxSeasonId } = useTeam();
  const effectiveSeasonId = seasonId !== undefined ? seasonId : ctxSeasonId;
  const queryClient = useQueryClient();
  const queryKey = ['training_sessions', activeTeam?.id, effectiveSeasonId] as const;

  const { data: sessions = [], isLoading } = useQuery({
    queryKey,
    queryFn: async () => {
      let query = supabase.from('training_sessions').select('*').eq('team_id', activeTeam!.id).eq('is_personal', false);
      if (effectiveSeasonId) query = query.eq('season_id', effectiveSeasonId);
      const { data } = await query;
      return (data ?? []).map(dbToTraining);
    },
    enabled: !!activeTeam,
  });

  const refresh = useCallback(() => queryClient.invalidateQueries({ queryKey }), [queryClient, queryKey]);

  const addSession = useCallback(async (session: TrainingSession) => {
    if (!activeTeam) return;
    const dbSession = trainingToDb(session, activeTeam.id);
    if (effectiveSeasonId) (dbSession as any).season_id = effectiveSeasonId;
    await supabase.from('training_sessions').insert(dbSession);
    refresh();
  }, [activeTeam, effectiveSeasonId, refresh]);

  const updateSession = useCallback(async (id: string, updates: Partial<TrainingSession>) => {
    await supabase.from('training_sessions').update(trainingUpdatesToDb(updates)).eq('id', id);
    refresh();
  }, [refresh]);

  const deleteSession = useCallback(async (id: string) => {
    await supabase.from('training_sessions').delete().eq('id', id);
    refresh();
  }, [refresh]);

  return { sessions, isLoading, addSession, updateSession, deleteSession, refresh };
}

export function useDrills() {
  const { activeTeam } = useTeam();
  const queryClient = useQueryClient();
  const queryKey = ['drills', activeTeam?.id] as const;

  const { data: drills = [], isLoading } = useQuery({
    queryKey,
    queryFn: async () => {
      const { data } = await supabase.from('drills').select('*').eq('team_id', activeTeam!.id);
      return (data ?? []).map(dbToDrill);
    },
    enabled: !!activeTeam,
  });

  const refresh = useCallback(() => queryClient.invalidateQueries({ queryKey }), [queryClient, queryKey]);

  const addDrill = useCallback(async (drill: Drill) => {
    if (!activeTeam) return;
    await supabase.from('drills').insert(drillToDb(drill, activeTeam.id));
    refresh();
  }, [activeTeam, refresh]);

  const updateDrill = useCallback(async (id: string, updates: Partial<Drill>) => {
    await supabase.from('drills').update(drillUpdatesToDb(updates)).eq('id', id);
    refresh();
  }, [refresh]);

  const deleteDrill = useCallback(async (id: string) => {
    await supabase.from('drills').delete().eq('id', id);
    refresh();
  }, [refresh]);

  return { drills, isLoading, addDrill, updateDrill, deleteDrill, refresh };
}

export function usePlays() {
  const { activeTeam } = useTeam();
  const queryClient = useQueryClient();
  const queryKey = ['plays', activeTeam?.id] as const;

  const { data: plays = [], isLoading } = useQuery({
    queryKey,
    queryFn: async () => {
      const { data } = await supabase.from('plays').select('*').eq('team_id', activeTeam!.id);
      return (data ?? []).map(dbToPlay);
    },
    enabled: !!activeTeam,
  });

  const refresh = useCallback(() => queryClient.invalidateQueries({ queryKey }), [queryClient, queryKey]);

  const addPlay = useCallback(async (play: Play) => {
    if (!activeTeam) return;
    await supabase.from('plays').insert(playToDb(play, activeTeam.id));
    refresh();
  }, [activeTeam, refresh]);

  const updatePlay = useCallback(async (id: string, updates: Partial<Play>) => {
    await supabase.from('plays').update(playUpdatesToDb(updates)).eq('id', id);
    refresh();
  }, [refresh]);

  const deletePlay = useCallback(async (id: string) => {
    await supabase.from('plays').delete().eq('id', id);
    refresh();
  }, [refresh]);

  return { plays, isLoading, addPlay, updatePlay, deletePlay, refresh };
}

export function useIDPs() {
  const { activeTeam } = useTeam();
  const queryClient = useQueryClient();
  const queryKey = ['idps', activeTeam?.id] as const;

  const { data: idps = [], isLoading } = useQuery({
    queryKey,
    queryFn: async () => {
      const { data } = await supabase.from('idps').select('*').eq('team_id', activeTeam!.id);
      return (data ?? []).map(dbToIDP);
    },
    enabled: !!activeTeam,
  });

  const refresh = useCallback(() => queryClient.invalidateQueries({ queryKey }), [queryClient, queryKey]);

  const addIDP = useCallback(async (idp: IndividualDevelopmentPlan) => {
    if (!activeTeam) return;
    await supabase.from('idps').insert(idpToDb(idp, activeTeam.id));
    refresh();
  }, [activeTeam, refresh]);

  const updateIDP = useCallback(async (id: string, updates: Partial<IndividualDevelopmentPlan>) => {
    await supabase.from('idps').update(idpUpdatesToDb(updates)).eq('id', id);
    refresh();
  }, [refresh]);

  const deleteIDP = useCallback(async (id: string) => {
    await supabase.from('idps').delete().eq('id', id);
    refresh();
  }, [refresh]);

  return { idps, isLoading, addIDP, updateIDP, deleteIDP, refresh };
}

export function useTestResults() {
  const { activeTeam } = useTeam();
  const queryClient = useQueryClient();
  const queryKey = ['test_results', activeTeam?.id] as const;

  const { data: tests = [], isLoading } = useQuery({
    queryKey,
    queryFn: async () => {
      const { data } = await supabase.from('test_results').select('*').eq('team_id', activeTeam!.id);
      return (data ?? []).map(dbToTestResult);
    },
    enabled: !!activeTeam,
  });

  const refresh = useCallback(() => queryClient.invalidateQueries({ queryKey }), [queryClient, queryKey]);

  const addTest = useCallback(async (test: TestResult) => {
    if (!activeTeam) return;
    await supabase.from('test_results').insert(testResultToDb(test, activeTeam.id));
    refresh();
  }, [activeTeam, refresh]);

  const updateTest = useCallback(async (id: string, updates: Partial<TestResult>) => {
    await supabase.from('test_results').update(testResultUpdatesToDb(updates)).eq('id', id);
    refresh();
  }, [refresh]);

  const deleteTest = useCallback(async (id: string) => {
    await supabase.from('test_results').delete().eq('id', id);
    refresh();
  }, [refresh]);

  return { tests, isLoading, addTest, updateTest, deleteTest, refresh };
}

// ── team_settings: one shared cached row backing several hooks below. Previously each of
// these ran its own independent `.single()` fetch of the same team_settings row — e.g.
// Dashboard.tsx mounts useWeeklyFocus() and useCoachNotes() together, which meant two
// separate round trips for the same row on every single dashboard visit. ──

function useTeamSettingsRow() {
  const { activeTeam } = useTeam();
  const queryKey = ['team_settings', activeTeam?.id] as const;
  const query = useQuery({
    queryKey,
    queryFn: async () => {
      const { data } = await supabase.from('team_settings').select('*').eq('team_id', activeTeam!.id).single();
      return data as any;
    },
    enabled: !!activeTeam,
  });
  return { ...query, queryKey, activeTeam };
}

export function useWeeklyFocus() {
  const { data, queryKey, activeTeam } = useTeamSettingsRow();
  const queryClient = useQueryClient();
  const focus = data?.weekly_focus ?? '';

  const saveFocus = useCallback(async (newFocus: string) => {
    if (!activeTeam) return;
    await supabase.from('team_settings').update({ weekly_focus: newFocus, updated_at: new Date().toISOString() })
      .eq('team_id', activeTeam.id);
    queryClient.setQueryData(queryKey, (old: any) => ({ ...old, weekly_focus: newFocus }));
  }, [activeTeam, queryClient, queryKey]);

  return { focus, saveFocus };
}

export function useCoachNotes() {
  const { data, queryKey, activeTeam } = useTeamSettingsRow();
  const queryClient = useQueryClient();
  const notes = data?.coach_notes ?? '';

  const saveNotes = useCallback(async (newNotes: string) => {
    if (!activeTeam) return;
    await supabase.from('team_settings').update({ coach_notes: newNotes, updated_at: new Date().toISOString() })
      .eq('team_id', activeTeam.id);
    queryClient.setQueryData(queryKey, (old: any) => ({ ...old, coach_notes: newNotes }));
  }, [activeTeam, queryClient, queryKey]);

  return { notes, saveNotes };
}

export function usePlayCategories() {
  const { data, queryKey, activeTeam } = useTeamSettingsRow();
  const queryClient = useQueryClient();
  const categories = data?.play_categories ?? ['System', 'Set Play', 'Special Teams'];

  const addCategory = useCallback(async (category: string) => {
    if (!activeTeam) return;
    const updated = [...categories, category];
    await supabase.from('team_settings').update({ play_categories: updated }).eq('team_id', activeTeam.id);
    queryClient.setQueryData(queryKey, (old: any) => ({ ...old, play_categories: updated }));
  }, [activeTeam, categories, queryClient, queryKey]);

  const deleteCategory = useCallback(async (category: string) => {
    if (!activeTeam) return;
    const updated = categories.filter((c: string) => c !== category);
    await supabase.from('team_settings').update({ play_categories: updated }).eq('team_id', activeTeam.id);
    queryClient.setQueryData(queryKey, (old: any) => ({ ...old, play_categories: updated }));
  }, [activeTeam, categories, queryClient, queryKey]);

  return { categories, addCategory, deleteCategory };
}

export function useTestTypes() {
  const DEFAULT_TYPES = ['Fitness', 'Skill'];
  const { data, queryKey, activeTeam } = useTeamSettingsRow();
  const queryClient = useQueryClient();
  const testTypes = data?.test_types ?? DEFAULT_TYPES;

  const addTestType = useCallback(async (type: string) => {
    if (!activeTeam) return;
    const updated = [...testTypes, type];
    await supabase.from('team_settings').update({ test_types: updated } as any).eq('team_id', activeTeam.id);
    queryClient.setQueryData(queryKey, (old: any) => ({ ...old, test_types: updated }));
  }, [activeTeam, testTypes, queryClient, queryKey]);

  const deleteTestType = useCallback(async (type: string) => {
    if (!activeTeam) return;
    const updated = testTypes.filter((t: string) => t !== type);
    await supabase.from('team_settings').update({ test_types: updated } as any).eq('team_id', activeTeam.id);
    queryClient.setQueryData(queryKey, (old: any) => ({ ...old, test_types: updated }));
  }, [activeTeam, testTypes, queryClient, queryKey]);

  return { testTypes, addTestType, deleteTestType };
}

export function useGameCategories() {
  const { data, queryKey, activeTeam, refetch } = useTeamSettingsRow();
  const queryClient = useQueryClient();
  const categories = data?.game_categories ?? [];

  const addCategory = useCallback(async (category: string) => {
    if (!activeTeam) return;
    const trimmed = category.trim();
    if (!trimmed || categories.includes(trimmed)) return;
    const updated = [...categories, trimmed];
    await supabase.from('team_settings').update({ game_categories: updated } as any).eq('team_id', activeTeam.id);
    queryClient.setQueryData(queryKey, (old: any) => ({ ...old, game_categories: updated }));
  }, [activeTeam, categories, queryClient, queryKey]);

  const deleteCategory = useCallback(async (category: string) => {
    if (!activeTeam) return;
    const updated = categories.filter((c: string) => c !== category);
    await supabase.from('team_settings').update({ game_categories: updated } as any).eq('team_id', activeTeam.id);
    queryClient.setQueryData(queryKey, (old: any) => ({ ...old, game_categories: updated }));
  }, [activeTeam, categories, queryClient, queryKey]);

  return { categories, addCategory, deleteCategory, refresh: refetch };
}

// --- DB mapping helpers ---

function dbToPlayer(row: any): Player {
  return {
    id: row.id,
    name: row.name,
    positions: row.positions ?? [],
    stickSide: row.stick_side ?? 'Left',
    jerseyNumber: row.jersey_number ?? 0,
    status: row.status ?? 'Active',
    notes: row.notes ?? '',
    focusFlag: row.focus_flag ?? false,
    displayName: row.display_name ?? undefined,
    userId: row.user_id ?? undefined,
    inviteEmail: row.invite_email ?? undefined,
  };
}

function playerToDb(p: Player, teamId: string) {
  return {
    id: p.id,
    team_id: teamId,
    name: p.name,
    positions: p.positions,
    stick_side: p.stickSide,
    jersey_number: p.jerseyNumber,
    status: p.status,
    notes: p.notes,
    focus_flag: p.focusFlag,
    display_name: p.displayName || null,
    invite_email: p.inviteEmail || null,
  };
}

function playerUpdatesToDb(u: Partial<Player>) {
  const r: any = {};
  if (u.name !== undefined) r.name = u.name;
  if (u.positions !== undefined) r.positions = u.positions;
  if (u.stickSide !== undefined) r.stick_side = u.stickSide;
  if (u.jerseyNumber !== undefined) r.jersey_number = u.jerseyNumber;
  if (u.status !== undefined) r.status = u.status;
  if (u.notes !== undefined) r.notes = u.notes;
  if (u.focusFlag !== undefined) r.focus_flag = u.focusFlag;
  if (u.displayName !== undefined) r.display_name = u.displayName || null;
  if (u.inviteEmail !== undefined) r.invite_email = u.inviteEmail;
  return r;
}

function dbToTraining(row: any): TrainingSession {
  // teams may be stored as last element of sections array with _type: 'teams_meta'
  const rawSections = row.sections ?? [];
  const teamsMeta = rawSections.find((s: any) => s._type === 'teams_meta');
  const sections = rawSections.filter((s: any) => !s._type);
  return {
    id: row.id,
    date: row.date,
    theme: row.theme,
    duration: row.duration,
    playerIds: row.player_ids ?? [],
    sections,
    teams: teamsMeta?.teams,
    isPersonal: row.is_personal ?? false,
    createdByPlayerId: row.created_by_player_id ?? undefined,
    rpeRating: row.rpe_rating ?? undefined,
  };
}

function trainingToDb(s: TrainingSession, teamId: string) {
  const sectionsWithMeta = s.teams && s.teams.length > 0
    ? [...(s.sections as any), { _type: 'teams_meta', teams: s.teams }]
    : s.sections as any;
  return {
    id: s.id,
    team_id: teamId,
    date: s.date,
    theme: s.theme,
    duration: s.duration,
    player_ids: s.playerIds,
    sections: sectionsWithMeta,
    is_personal: s.isPersonal ?? false,
    created_by_player_id: s.createdByPlayerId ?? null,
    rpe_rating: s.rpeRating ?? null,
  };
}

function trainingUpdatesToDb(u: Partial<TrainingSession>) {
  const r: any = {};
  if (u.date !== undefined) r.date = u.date;
  if (u.theme !== undefined) r.theme = u.theme;
  if (u.duration !== undefined) r.duration = u.duration;
  if (u.playerIds !== undefined) r.player_ids = u.playerIds;
  if (u.sections !== undefined || u.teams !== undefined) {
    const sections = u.sections ?? [];
    const teams = u.teams;
    r.sections = teams && teams.length > 0
      ? [...(sections as any), { _type: 'teams_meta', teams }]
      : sections;
  }
  if (u.isPersonal !== undefined) r.is_personal = u.isPersonal;
  if (u.createdByPlayerId !== undefined) r.created_by_player_id = u.createdByPlayerId;
  if (u.rpeRating !== undefined) r.rpe_rating = u.rpeRating;
  return r;
}

function dbToDrill(row: any): Drill {
  return {
    id: row.id,
    name: row.name,
    description: row.description ?? '',
    categories: row.categories ?? [],
    videoUrl: row.video_url,
    linkedLayoutIds: row.linked_layout_ids ?? [],
    mediaFiles: row.media_files ?? [],
    directVideoUrl: row.direct_video_url,
    thumbnailUrl: row.thumbnail_url,
    mediaFetched: row.media_fetched ?? false,
    isFavorite: row.is_favorite ?? false,
  };
}

function drillToDb(d: Drill, teamId: string) {
  return {
    id: d.id,
    team_id: teamId,
    name: d.name,
    description: d.description,
    categories: d.categories,
    video_url: d.videoUrl,
    linked_layout_ids: d.linkedLayoutIds,
    media_files: d.mediaFiles as any,
  };
}

function drillUpdatesToDb(u: Partial<Drill>) {
  const r: any = {};
  if (u.name !== undefined) r.name = u.name;
  if (u.description !== undefined) r.description = u.description;
  if (u.categories !== undefined) r.categories = u.categories;
  if (u.videoUrl !== undefined) r.video_url = u.videoUrl;
  if (u.linkedLayoutIds !== undefined) r.linked_layout_ids = u.linkedLayoutIds;
  if (u.mediaFiles !== undefined) r.media_files = u.mediaFiles;
  if (u.directVideoUrl !== undefined) r.direct_video_url = u.directVideoUrl;
  if (u.thumbnailUrl !== undefined) r.thumbnail_url = u.thumbnailUrl;
  if (u.mediaFetched !== undefined) r.media_fetched = u.mediaFetched;
  if (u.isFavorite !== undefined) r.is_favorite = u.isFavorite;
  return r;
}

function dbToPlay(row: any): Play {
  return {
    id: row.id,
    name: row.name,
    category: row.category ?? 'System',
    diagramUrl: row.diagram_url,
    keyPoints: row.key_points ?? [],
    videoUrl: row.video_url,
    tags: row.tags ?? [],
    linkedLayoutIds: row.linked_layout_ids ?? [],
    mediaFiles: row.media_files ?? [],
  };
}

function playToDb(p: Play, teamId: string) {
  return {
    id: p.id,
    team_id: teamId,
    name: p.name,
    category: p.category,
    diagram_url: p.diagramUrl,
    key_points: p.keyPoints,
    video_url: p.videoUrl,
    tags: p.tags,
    linked_layout_ids: p.linkedLayoutIds,
    media_files: p.mediaFiles as any,
  };
}

function playUpdatesToDb(u: Partial<Play>) {
  const r: any = {};
  if (u.name !== undefined) r.name = u.name;
  if (u.category !== undefined) r.category = u.category;
  if (u.diagramUrl !== undefined) r.diagram_url = u.diagramUrl;
  if (u.keyPoints !== undefined) r.key_points = u.keyPoints;
  if (u.videoUrl !== undefined) r.video_url = u.videoUrl;
  if (u.tags !== undefined) r.tags = u.tags;
  if (u.linkedLayoutIds !== undefined) r.linked_layout_ids = u.linkedLayoutIds;
  if (u.mediaFiles !== undefined) r.media_files = u.mediaFiles;
  return r;
}

function dbToIDP(row: any): IndividualDevelopmentPlan {
  return {
    id: row.id,
    playerId: row.player_id,
    goal: row.goal,
    startDate: row.start_date,
    endDate: row.end_date,
    focusAreas: row.focus_areas ?? [],
    shortTermGoals: row.short_term_goals ?? [],
    coachNotes: row.coach_notes ?? '',
    completed: row.completed ?? false,
    lastUpdated: row.last_updated ?? '',
  };
}

function idpToDb(i: IndividualDevelopmentPlan, teamId: string) {
  return {
    id: i.id,
    team_id: teamId,
    player_id: i.playerId,
    goal: i.goal,
    start_date: i.startDate,
    end_date: i.endDate,
    focus_areas: i.focusAreas,
    short_term_goals: i.shortTermGoals,
    coach_notes: i.coachNotes,
    completed: i.completed,
    last_updated: i.lastUpdated,
  };
}

function idpUpdatesToDb(u: Partial<IndividualDevelopmentPlan>) {
  const r: any = {};
  if (u.playerId !== undefined) r.player_id = u.playerId;
  if (u.goal !== undefined) r.goal = u.goal;
  if (u.startDate !== undefined) r.start_date = u.startDate;
  if (u.endDate !== undefined) r.end_date = u.endDate;
  if (u.focusAreas !== undefined) r.focus_areas = u.focusAreas;
  if (u.shortTermGoals !== undefined) r.short_term_goals = u.shortTermGoals;
  if (u.coachNotes !== undefined) r.coach_notes = u.coachNotes;
  if (u.completed !== undefined) r.completed = u.completed;
  if (u.lastUpdated !== undefined) r.last_updated = u.lastUpdated;
  return r;
}

function dbToTestResult(row: any): TestResult {
  return {
    id: row.id,
    playerId: row.player_id,
    testType: row.test_type as 'Fitness' | 'Skill',
    testName: row.test_name,
    date: row.date,
    result: row.result,
    previousResult: row.previous_result,
    trend: row.trend as 'up' | 'down' | 'same',
  };
}

function testResultToDb(t: TestResult, teamId: string) {
  return {
    id: t.id,
    team_id: teamId,
    player_id: t.playerId,
    test_type: t.testType,
    test_name: t.testName,
    date: t.date,
    result: t.result,
    previous_result: t.previousResult,
    trend: t.trend,
  };
}

function testResultUpdatesToDb(u: Partial<TestResult>) {
  const r: any = {};
  if (u.playerId !== undefined) r.player_id = u.playerId;
  if (u.testType !== undefined) r.test_type = u.testType;
  if (u.testName !== undefined) r.test_name = u.testName;
  if (u.date !== undefined) r.date = u.date;
  if (u.result !== undefined) r.result = u.result;
  if (u.previousResult !== undefined) r.previous_result = u.previousResult;
  if (u.trend !== undefined) r.trend = u.trend;
  return r;
}

// ── RPE Ratings ──────────────────────────────────────────────

export function useRPERatings(playerId?: string, seasonId?: string | null) {
  const { activeTeam, selectedSeasonId: ctxSeasonId } = useTeam();
  const effectiveSeasonId = seasonId !== undefined ? seasonId : ctxSeasonId;
  const queryClient = useQueryClient();
  const queryKey = ['player_rpe_ratings', activeTeam?.id, playerId, effectiveSeasonId] as const;

  const { data: ratings = [], isLoading } = useQuery({
    queryKey,
    queryFn: async () => {
      let query = supabase
        .from('player_rpe_ratings')
        .select('*')
        .eq('team_id', activeTeam!.id);
      if (playerId) query = query.eq('player_id', playerId);
      if (effectiveSeasonId) query = query.eq('season_id', effectiveSeasonId);
      const { data } = await query;
      return (data ?? []).map(dbToRPE);
    },
    enabled: !!activeTeam,
  });

  const refresh = useCallback(() => queryClient.invalidateQueries({ queryKey }), [queryClient, queryKey]);

  const addRating = useCallback(async (rating: Omit<PlayerRPERating, 'id' | 'createdAt'>) => {
    if (!activeTeam) return;
    const row: any = {
      player_id: rating.playerId,
      team_id: activeTeam.id,
      session_type: rating.sessionType,
      session_id: rating.sessionId,
      rating: rating.rating,
    };
    if (effectiveSeasonId) row.season_id = effectiveSeasonId;
    const { error } = await supabase.from('player_rpe_ratings').upsert(row, { onConflict: 'player_id,session_type,session_id' });
    if (error) throw error;
    refresh();
  }, [activeTeam, effectiveSeasonId, refresh]);

  return { ratings, isLoading, addRating, refresh };
}

function dbToRPE(row: any): PlayerRPERating {
  return {
    id: row.id,
    playerId: row.player_id,
    teamId: row.team_id,
    sessionType: row.session_type,
    sessionId: row.session_id,
    rating: row.rating,
    createdAt: row.created_at,
  };
}

// ── Personal Trainings (now stored in training_sessions with is_personal=true) ──

export function usePersonalTrainings(playerId?: string) {
  const { activeTeam } = useTeam();
  const queryClient = useQueryClient();
  const queryKey = ['personal_trainings', activeTeam?.id, playerId] as const;

  const { data: trainings = [], isLoading } = useQuery({
    queryKey,
    queryFn: async () => {
      let query = supabase
        .from('training_sessions')
        .select('*')
        .eq('team_id', activeTeam!.id)
        .eq('is_personal', true)
        .order('date', { ascending: false });
      if (playerId) query = query.eq('created_by_player_id', playerId);
      const { data } = await query;
      return (data ?? []).map(dbTrainingToPersonal);
    },
    enabled: !!activeTeam,
  });

  const refresh = useCallback(() => queryClient.invalidateQueries({ queryKey }), [queryClient, queryKey]);

  const addTraining = useCallback(async (training: Omit<PersonalTraining, 'id' | 'createdAt'>) => {
    if (!activeTeam) return;
    const { error } = await supabase.from('training_sessions').insert({
      team_id: activeTeam.id,
      date: training.date,
      theme: training.description || 'Personlig träning',
      duration: training.duration,
      is_personal: true,
      created_by_player_id: training.playerId,
      rpe_rating: training.rpeRating,
      player_ids: [training.playerId],
      sections: [],
    });
    if (error) throw error;
    refresh();
  }, [activeTeam, refresh]);

  const deleteTraining = useCallback(async (id: string) => {
    await supabase.from('training_sessions').delete().eq('id', id).eq('is_personal', true);
    refresh();
  }, [refresh]);

  return { trainings, isLoading, addTraining, deleteTraining, refresh };
}

function dbTrainingToPersonal(row: any): PersonalTraining {
  return {
    id: row.id,
    playerId: row.created_by_player_id ?? '',
    teamId: row.team_id,
    date: row.date,
    description: row.theme ?? '',
    duration: row.duration ?? 60,
    rpeRating: row.rpe_rating ?? 3,
    createdAt: row.created_at,
  };
}

// ── All Training Sessions (including personal) for history/coach views ──

export function useAllTrainingSessions() {
  const { activeTeam } = useTeam();
  const queryClient = useQueryClient();
  const queryKey = ['all_training_sessions', activeTeam?.id] as const;

  const { data: sessions = [], isLoading } = useQuery({
    queryKey,
    queryFn: async () => {
      const { data } = await supabase
        .from('training_sessions')
        .select('*')
        .eq('team_id', activeTeam!.id)
        .order('date', { ascending: false });
      return (data ?? []).map(dbToTraining);
    },
    enabled: !!activeTeam,
  });

  const refresh = useCallback(() => queryClient.invalidateQueries({ queryKey }), [queryClient, queryKey]);

  return { sessions, isLoading, refresh };
}
