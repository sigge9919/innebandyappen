import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";

/**
 * Otypad Supabase-klient för videoanalysens tabeller. De genererade typerna i
 * integrations/supabase/types.ts känner inte till tabellerna förrän typerna
 * genereras om, så vi går förbi dem här.
 */
export const db = supabase as unknown as SupabaseClient;

/** Kasta ett läsbart fel för ett Supabase-svar. */
export function must<T>(res: { data: T | null; error: { message: string } | null }): T {
  if (res.error) throw new Error(res.error.message);
  return res.data as T;
}

/** Tränarrollerna får ändra (samma som is_coach i databasen). */
export function canEditVideo(role: string | null | undefined): boolean {
  return role === "head_coach" || role === "assistant_coach" || role === "stats_coach";
}

export function isGoalkeeper(p: { positions?: string[] | null }): boolean {
  return (p.positions ?? []).includes("Goalkeeper");
}
