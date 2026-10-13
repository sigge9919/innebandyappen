-- Fixes for "sometimes slow loading data", found via Supabase's performance advisor
-- (get_advisors type=performance) and confirmed against the live schema (pg_policies/
-- pg_proc), not the migration history in this repo, which — as established in the
-- preceding RLS-fix migrations — has drifted from what's actually deployed.
--
-- Three issues, all closed by this migration:
--
-- 1. 25 foreign key columns (team_id, player_id, season_id, user_id, created_by across
--    nearly every table) had no covering index. Every single RLS-protected query in this
--    app filters or joins on one of these — including inside is_coach()/is_head_coach()/
--    my_team_ids(), which every query invokes — so each one forced a sequential scan.
--    This is the most likely cause of "sometimes slow": cost grows with table/team size
--    rather than being a single consistently-slow page, matching occasional,
--    data-dependent slowness.
--
-- 2. 14 RLS policies called auth.uid()/auth.role() directly in their USING/WITH CHECK
--    expressions, which Postgres re-evaluates once per row instead of once per query.
--    Wrapping the call as (select auth.uid()) lets the planner treat it as a one-time
--    InitPlan.
--
-- 3. 73 cases of multiple permissive policies stacked on the same table/role/command —
--    mostly a "Coaches hanterar X" (FOR ALL) policy whose implicit SELECT grant duplicated
--    the dedicated "Se X" SELECT policy that already covers coaches too (coaches are team
--    members). Postgres evaluates and ORs every permissive policy for a command, so each
--    read paid for two policy evaluations where one would do. Split each FOR ALL policy
--    into INSERT/UPDATE/DELETE only, and merged genuinely-overlapping write policies
--    (coach vs. player-self) into one OR'd policy instead of two separate ones.
--
-- Left deliberately untouched: `teams` still has two overlapping UPDATE policies
-- ("Coaches uppdaterar lag" and the billing-status-only service-role policy). Consolidating
-- them touches an access-control question (the coach-wide policy has no WITH CHECK, so it
-- doesn't actually stop a coach from writing billing columns) rather than a pure
-- performance one, so it's left for a separate decision.

-- ============================================================
-- PART 1: Indexes on unindexed foreign keys
-- ============================================================

CREATE INDEX IF NOT EXISTS idx_drills_team_id ON public.drills(team_id);
CREATE INDEX IF NOT EXISTS idx_games_team_id ON public.games(team_id);
CREATE INDEX IF NOT EXISTS idx_games_season_id ON public.games(season_id);
CREATE INDEX IF NOT EXISTS idx_idps_team_id ON public.idps(team_id);
CREATE INDEX IF NOT EXISTS idx_idps_player_id ON public.idps(player_id);
CREATE INDEX IF NOT EXISTS idx_line_layouts_team_id ON public.line_layouts(team_id);
CREATE INDEX IF NOT EXISTS idx_personal_trainings_team_id ON public.personal_trainings(team_id);
CREATE INDEX IF NOT EXISTS idx_personal_trainings_player_id ON public.personal_trainings(player_id);
CREATE INDEX IF NOT EXISTS idx_player_rpe_ratings_team_id ON public.player_rpe_ratings(team_id);
CREATE INDEX IF NOT EXISTS idx_player_rpe_ratings_player_id ON public.player_rpe_ratings(player_id);
CREATE INDEX IF NOT EXISTS idx_player_rpe_ratings_season_id ON public.player_rpe_ratings(season_id);
CREATE INDEX IF NOT EXISTS idx_players_team_id ON public.players(team_id);
CREATE INDEX IF NOT EXISTS idx_players_user_id ON public.players(user_id);
CREATE INDEX IF NOT EXISTS idx_plays_team_id ON public.plays(team_id);
CREATE INDEX IF NOT EXISTS idx_seasons_team_id ON public.seasons(team_id);
CREATE INDEX IF NOT EXISTS idx_tactics_layouts_team_id ON public.tactics_layouts(team_id);
CREATE INDEX IF NOT EXISTS idx_tactics_layouts_created_by ON public.tactics_layouts(created_by);
CREATE INDEX IF NOT EXISTS idx_team_members_team_id ON public.team_members(team_id);
CREATE INDEX IF NOT EXISTS idx_team_members_user_id ON public.team_members(user_id);
CREATE INDEX IF NOT EXISTS idx_teams_created_by ON public.teams(created_by);
CREATE INDEX IF NOT EXISTS idx_test_results_team_id ON public.test_results(team_id);
CREATE INDEX IF NOT EXISTS idx_test_results_player_id ON public.test_results(player_id);
CREATE INDEX IF NOT EXISTS idx_training_sessions_team_id ON public.training_sessions(team_id);
CREATE INDEX IF NOT EXISTS idx_training_sessions_season_id ON public.training_sessions(season_id);
CREATE INDEX IF NOT EXISTS idx_user_dashboard_preferences_team_id ON public.user_dashboard_preferences(team_id);

-- ============================================================
-- PART 2: Wrap auth.<fn>() calls so they evaluate once per query, not once per row
-- ============================================================

ALTER POLICY "Coaches kan skapa uppställningar" ON public.line_layouts
  WITH CHECK (team_id IN (SELECT team_id FROM team_members WHERE user_id = (select auth.uid()) AND role = ANY (ARRAY['head_coach'::member_role, 'assistant_coach'::member_role, 'stats_coach'::member_role])));
ALTER POLICY "Coaches kan ändra uppställningar" ON public.line_layouts
  USING (team_id IN (SELECT team_id FROM team_members WHERE user_id = (select auth.uid()) AND role = ANY (ARRAY['head_coach'::member_role, 'assistant_coach'::member_role, 'stats_coach'::member_role])));
ALTER POLICY "Coaches kan ta bort uppställningar" ON public.line_layouts
  USING (team_id IN (SELECT team_id FROM team_members WHERE user_id = (select auth.uid()) AND role = ANY (ARRAY['head_coach'::member_role, 'assistant_coach'::member_role, 'stats_coach'::member_role])));
ALTER POLICY "Lagmedlemmar kan se uppställningar" ON public.line_layouts
  USING (team_id IN (SELECT team_id FROM team_members WHERE user_id = (select auth.uid())));

ALTER POLICY "Lagmedlemmar kan se taktiklayouter" ON public.tactics_layouts
  USING (team_id IN (SELECT team_id FROM team_members WHERE user_id = (select auth.uid())));

ALTER POLICY "Användare kan radera egna inställningar" ON public.user_dashboard_preferences
  USING (user_id = (select auth.uid()));
ALTER POLICY "Användare kan se egna inställningar" ON public.user_dashboard_preferences
  USING (user_id = (select auth.uid()) AND team_id IN (SELECT team_id FROM team_members WHERE user_id = (select auth.uid())));
ALTER POLICY "Användare kan skapa egna inställningar" ON public.user_dashboard_preferences
  WITH CHECK (user_id = (select auth.uid()) AND team_id IN (SELECT team_id FROM team_members WHERE user_id = (select auth.uid())));
ALTER POLICY "Användare kan uppdatera egna inställningar" ON public.user_dashboard_preferences
  USING (user_id = (select auth.uid()));

ALTER POLICY "Skapa lag" ON public.teams
  WITH CHECK (created_by = (select auth.uid()));
ALTER POLICY "Endast service role kan uppdatera betalningsstatus" ON public.teams
  WITH CHECK ((select auth.role()) = 'service_role'::text);

-- ============================================================
-- PART 3: Split FOR ALL policies (drop their redundant SELECT grant) and merge
-- genuinely-overlapping write policies, closing the remaining 3 initplan findings
-- (player_rpe_ratings' and training_sessions' player-self policies) along the way.
-- ============================================================

DROP POLICY IF EXISTS "Coaches hanterar övningar" ON public.drills;
CREATE POLICY "Coaches lägger till övningar" ON public.drills FOR INSERT TO authenticated WITH CHECK (is_coach(team_id));
CREATE POLICY "Coaches ändrar övningar" ON public.drills FOR UPDATE TO authenticated USING (is_coach(team_id)) WITH CHECK (is_coach(team_id));
CREATE POLICY "Coaches tar bort övningar" ON public.drills FOR DELETE TO authenticated USING (is_coach(team_id));

DROP POLICY IF EXISTS "Coaches hanterar matcher" ON public.games;
CREATE POLICY "Coaches lägger till matcher" ON public.games FOR INSERT TO authenticated WITH CHECK (is_coach(team_id));
CREATE POLICY "Coaches ändrar matcher" ON public.games FOR UPDATE TO authenticated USING (is_coach(team_id)) WITH CHECK (is_coach(team_id));
CREATE POLICY "Coaches tar bort matcher" ON public.games FOR DELETE TO authenticated USING (is_coach(team_id));

DROP POLICY IF EXISTS "Coaches hanterar IDP" ON public.idps;
CREATE POLICY "Coaches lägger till IDP" ON public.idps FOR INSERT TO authenticated WITH CHECK (is_coach(team_id));
CREATE POLICY "Coaches ändrar IDP" ON public.idps FOR UPDATE TO authenticated USING (is_coach(team_id)) WITH CHECK (is_coach(team_id));
CREATE POLICY "Coaches tar bort IDP" ON public.idps FOR DELETE TO authenticated USING (is_coach(team_id));

DROP POLICY IF EXISTS "Coaches hanterar personlig träning" ON public.personal_trainings;
CREATE POLICY "Coaches lägger till personlig träning" ON public.personal_trainings FOR INSERT TO authenticated WITH CHECK (is_coach(team_id));
CREATE POLICY "Coaches ändrar personlig träning" ON public.personal_trainings FOR UPDATE TO authenticated USING (is_coach(team_id)) WITH CHECK (is_coach(team_id));
CREATE POLICY "Coaches tar bort personlig träning" ON public.personal_trainings FOR DELETE TO authenticated USING (is_coach(team_id));

DROP POLICY IF EXISTS "Coaches hanterar spelare" ON public.players;
CREATE POLICY "Coaches lägger till spelare" ON public.players FOR INSERT TO authenticated WITH CHECK (is_coach(team_id));
CREATE POLICY "Coaches ändrar spelare" ON public.players FOR UPDATE TO authenticated USING (is_coach(team_id)) WITH CHECK (is_coach(team_id));
CREATE POLICY "Coaches tar bort spelare" ON public.players FOR DELETE TO authenticated USING (is_coach(team_id));

DROP POLICY IF EXISTS "Coaches hanterar spelsystem" ON public.plays;
CREATE POLICY "Coaches lägger till spelsystem" ON public.plays FOR INSERT TO authenticated WITH CHECK (is_coach(team_id));
CREATE POLICY "Coaches ändrar spelsystem" ON public.plays FOR UPDATE TO authenticated USING (is_coach(team_id)) WITH CHECK (is_coach(team_id));
CREATE POLICY "Coaches tar bort spelsystem" ON public.plays FOR DELETE TO authenticated USING (is_coach(team_id));

DROP POLICY IF EXISTS "Coaches hanterar säsonger" ON public.seasons;
CREATE POLICY "Coaches lägger till säsonger" ON public.seasons FOR INSERT TO authenticated WITH CHECK (is_coach(team_id));
CREATE POLICY "Coaches ändrar säsonger" ON public.seasons FOR UPDATE TO authenticated USING (is_coach(team_id)) WITH CHECK (is_coach(team_id));
CREATE POLICY "Coaches tar bort säsonger" ON public.seasons FOR DELETE TO authenticated USING (is_coach(team_id));

DROP POLICY IF EXISTS "Coaches ändrar settings" ON public.team_settings;
CREATE POLICY "Coaches lägger till settings" ON public.team_settings FOR INSERT TO authenticated WITH CHECK (is_coach(team_id));
CREATE POLICY "Coaches uppdaterar settings" ON public.team_settings FOR UPDATE TO authenticated USING (is_coach(team_id)) WITH CHECK (is_coach(team_id));

DROP POLICY IF EXISTS "Coaches hanterar testresultat" ON public.test_results;
CREATE POLICY "Coaches lägger till testresultat" ON public.test_results FOR INSERT TO authenticated WITH CHECK (is_coach(team_id));
CREATE POLICY "Coaches ändrar testresultat" ON public.test_results FOR UPDATE TO authenticated USING (is_coach(team_id)) WITH CHECK (is_coach(team_id));
CREATE POLICY "Coaches tar bort testresultat" ON public.test_results FOR DELETE TO authenticated USING (is_coach(team_id));

DROP POLICY IF EXISTS "Coaches kan hantera segment i sitt lag" ON public.training_segments;
CREATE POLICY "Coaches lägger till segment" ON public.training_segments FOR INSERT TO authenticated WITH CHECK (is_coach(team_id));
CREATE POLICY "Coaches ändrar segment" ON public.training_segments FOR UPDATE TO authenticated USING (is_coach(team_id)) WITH CHECK (is_coach(team_id));
CREATE POLICY "Coaches tar bort segment" ON public.training_segments FOR DELETE TO authenticated USING (is_coach(team_id));

DROP POLICY IF EXISTS "Huvudtränare hanterar medlemmar" ON public.team_members;
CREATE POLICY "Huvudtränare lägger till medlemmar" ON public.team_members FOR INSERT TO authenticated WITH CHECK (is_head_coach(team_id));
CREATE POLICY "Huvudtränare ändrar medlemmar" ON public.team_members FOR UPDATE TO authenticated USING (is_head_coach(team_id)) WITH CHECK (is_head_coach(team_id));
CREATE POLICY "Huvudtränare tar bort medlemmar" ON public.team_members FOR DELETE TO authenticated USING (is_head_coach(team_id));

DROP POLICY IF EXISTS "Coaches hanterar RPE" ON public.player_rpe_ratings;
DROP POLICY IF EXISTS "Spelare lägger till RPE" ON public.player_rpe_ratings;
CREATE POLICY "RPE-betyg läggs till" ON public.player_rpe_ratings FOR INSERT TO authenticated
  WITH CHECK (
    is_coach(team_id)
    OR player_id IN (SELECT id FROM public.players WHERE user_id = (select auth.uid()))
  );
CREATE POLICY "Coaches ändrar RPE" ON public.player_rpe_ratings FOR UPDATE TO authenticated USING (is_coach(team_id)) WITH CHECK (is_coach(team_id));
CREATE POLICY "Coaches tar bort RPE" ON public.player_rpe_ratings FOR DELETE TO authenticated USING (is_coach(team_id));

DROP POLICY IF EXISTS "Coaches hanterar träningspass" ON public.training_sessions;
DROP POLICY IF EXISTS "Spelare loggar personlig träning" ON public.training_sessions;
DROP POLICY IF EXISTS "Spelare tar bort egen personlig träning" ON public.training_sessions;
CREATE POLICY "Träningspass läggs till" ON public.training_sessions FOR INSERT TO authenticated
  WITH CHECK (
    is_coach(team_id)
    OR (
      is_personal = true
      AND created_by_player_id IN (
        SELECT id FROM public.players WHERE user_id = (select auth.uid()) AND team_id = training_sessions.team_id
      )
    )
  );
CREATE POLICY "Coaches ändrar träningspass" ON public.training_sessions FOR UPDATE TO authenticated USING (is_coach(team_id)) WITH CHECK (is_coach(team_id));
CREATE POLICY "Träningspass tas bort" ON public.training_sessions FOR DELETE TO authenticated
  USING (
    is_coach(team_id)
    OR (
      is_personal = true
      AND created_by_player_id IN (SELECT id FROM public.players WHERE user_id = (select auth.uid()))
    )
  );
