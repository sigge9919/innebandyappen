import { format } from "date-fns";
import { sv } from "date-fns/locale";

export function gameTitle(g: { opponent: string; location?: string | null }) {
  return g.location === "Away" ? `${g.opponent} – vi` : `vi – ${g.opponent}`;
}

export function gameDate(date: string) {
  const d = new Date(date);
  return Number.isNaN(d.getTime()) ? date : format(d, "EEE d MMM yyyy", { locale: sv });
}
