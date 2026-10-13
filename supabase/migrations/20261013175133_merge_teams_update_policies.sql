-- Last remaining performance-advisor finding: `teams` had two overlapping UPDATE policies
-- ("Coaches uppdaterar lag" and the billing-status-only service-role policy), each requiring
-- its own evaluation on every UPDATE. Merged into one policy with an OR'd WITH CHECK that
-- reproduces the exact same combined permission set as before — this is a pure consolidation,
-- not an access-control change. (The underlying gap — "Coaches uppdaterar lag" has no column
-- restriction, so a coach can currently set subscription_status/max_players directly — still
-- exists after this merge exactly as it did before; closing that is a separate decision.)

DROP POLICY IF EXISTS "Coaches uppdaterar lag" ON public.teams;
DROP POLICY IF EXISTS "Endast service role kan uppdatera betalningsstatus" ON public.teams;

CREATE POLICY "Lag uppdateras" ON public.teams
  FOR UPDATE TO public
  USING (true)
  WITH CHECK (is_coach(id) OR (select auth.role()) = 'service_role'::text);
