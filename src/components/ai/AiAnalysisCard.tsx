import { useCallback, useEffect, useState } from "react";
import { Sparkles, RefreshCw, Trash2 } from "lucide-react";
import { format } from "date-fns";
import { sv } from "date-fns/locale";
import { supabase } from "@/integrations/supabase/client";
import { db } from "@/lib/video/db";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

export interface AnalysisContent {
  summary: string;
  key_numbers: { label: string; value: string; comment: string }[];
  strengths: string[];
  improvements: string[];
  recommendations: { title: string; detail: string }[];
  players: { name: string; note: string }[];
  data_notes: string;
}

interface AnalysisRow {
  id: string;
  title: string;
  question: string | null;
  content: AnalysisContent;
  created_at: string;
}

/**
 * AI-analys av statistiken. Visar den senast sparade analysen för samma urval
 * och låter tränare skapa en ny (med valfri fråga eller fokus).
 */
export function AiAnalysisCard({
  teamId, scope, gameId, playerId, seasonId, title, canGenerate, buildStats, disabledReason,
}: {
  teamId: string;
  scope: "game" | "season" | "player";
  gameId?: string;
  playerId?: string;
  seasonId?: string | null;
  /** Beskriver urvalet, t.ex. "Säsong 2026/27, alla matcher". Sparade analyser matchas på rubriken. */
  title: string;
  canGenerate: boolean;
  buildStats: () => unknown;
  /** Om satt går det inte att skapa analys (t.ex. inga färdigspelade matcher). */
  disabledReason?: string;
}) {
  const [latest, setLatest] = useState<AnalysisRow | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [question, setQuestion] = useState("");
  const [showForm, setShowForm] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    let q = db.from("ai_analyses").select("id, title, question, content, created_at")
      .eq("team_id", teamId).eq("scope", scope).eq("title", title)
      .order("created_at", { ascending: false }).limit(1);
    if (gameId) q = q.eq("game_id", gameId);
    if (playerId) q = q.eq("player_id", playerId);
    const { data, error: e } = await q;
    setLatest(e ? null : ((data?.[0] as AnalysisRow | undefined) ?? null));
    setLoading(false);
  }, [teamId, scope, title, gameId, playerId]);

  useEffect(() => { load(); }, [load]);

  async function generate() {
    setBusy(true);
    setError(null);
    try {
      const { data, error: e } = await supabase.functions.invoke("ai-analysis", {
        body: {
          team_id: teamId,
          scope,
          game_id: gameId,
          player_id: playerId,
          season_id: seasonId ?? undefined,
          title,
          question: question.trim() || undefined,
          stats: buildStats(),
        },
      });
      if (e) {
        // Funktionen svarar med { error } och en felkod; plocka ut texten om den finns.
        let msg = e.message;
        const ctx = (e as { context?: Response }).context;
        if (ctx && typeof ctx.json === "function") {
          const body = await ctx.json().catch(() => null);
          if (body?.error) msg = body.error;
        }
        throw new Error(msg);
      }
      setLatest((data as { analysis: AnalysisRow }).analysis);
      setShowForm(false);
      setQuestion("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Kunde inte skapa analysen");
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!latest || !confirm("Ta bort analysen?")) return;
    const { error: e } = await db.from("ai_analyses").delete().eq("id", latest.id);
    if (e) setError(e.message);
    else load();
  }

  const c = latest?.content;

  return (
    <div className="space-y-4" data-testid="ai-analysis">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="flex items-center gap-2 font-semibold">
            <Sparkles className="h-4 w-4 text-primary" /> AI-analys
          </h3>
          <p className="text-xs text-muted-foreground">
            {latest
              ? `Skapad ${format(new Date(latest.created_at), "d MMM yyyy HH:mm", { locale: sv })} · ${latest.title}`
              : title}
          </p>
        </div>
        {canGenerate && !showForm && (
          <Button size="sm" variant={latest ? "outline" : "default"} className="gap-1.5" disabled={busy || !!disabledReason} onClick={() => setShowForm(true)}>
            {latest ? <RefreshCw className="h-4 w-4" /> : <Sparkles className="h-4 w-4" />}
            {latest ? "Ny analys" : "Skapa AI-analys"}
          </Button>
        )}
      </div>

      {disabledReason && canGenerate && <p className="text-sm text-muted-foreground">{disabledReason}</p>}

      {showForm && (
        <div className="space-y-2 rounded-md border border-border p-3">
          <label className="text-sm font-medium" htmlFor={`ai-q-${scope}`}>Fråga eller fokus (valfritt)</label>
          <Textarea
            id={`ai-q-${scope}`}
            value={question}
            maxLength={500}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="t.ex. Varför släpper vi in mål i andra perioden? Hur fungerar vårt powerplay?"
            className="h-20"
          />
          <div className="flex items-center gap-2">
            <Button size="sm" className="gap-1.5" disabled={busy} onClick={generate}>
              <Sparkles className="h-4 w-4" /> {busy ? "Analyserar… (kan ta en minut)" : "Analysera"}
            </Button>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => setShowForm(false)}>Avbryt</Button>
          </div>
          <p className="text-xs text-muted-foreground">
            Statistiken skickas till Claude (Anthropic) för analys. Spelarnas namn ingår.
          </p>
        </div>
      )}

      {error && <p className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>}

      {loading ? (
        <p className="text-sm text-muted-foreground">Laddar…</p>
      ) : !c ? (
        !showForm && (
          <p className="text-sm text-muted-foreground">
            {canGenerate ? "Ingen analys ännu för det här urvalet." : "Ingen analys har skapats ännu. Tränaren kan skapa en."}
          </p>
        )
      ) : (
        <div className="space-y-4 text-sm">
          {latest?.question && (
            <p className="text-xs text-muted-foreground">Fråga: <span className="italic">{latest.question}</span></p>
          )}
          <p className="leading-relaxed">{c.summary}</p>

          {c.key_numbers.length > 0 && (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {c.key_numbers.map((k, i) => (
                <div key={i} className="rounded-md border border-border p-2.5">
                  <div className="text-xs text-muted-foreground">{k.label}</div>
                  <div className="text-lg font-semibold tabular-nums">{k.value}</div>
                  <div className="text-xs text-muted-foreground">{k.comment}</div>
                </div>
              ))}
            </div>
          )}

          <div className="grid gap-4 md:grid-cols-2">
            <List title="Det som fungerar" items={c.strengths} tone="text-success" />
            <List title="Att förbättra" items={c.improvements} tone="text-amber-400" />
          </div>

          {c.recommendations.length > 0 && (
            <div>
              <h4 className="mb-1.5 font-medium">Rekommendationer</h4>
              <ol className="space-y-1.5">
                {c.recommendations.map((r, i) => (
                  <li key={i} className="flex gap-2">
                    <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-primary text-xs text-primary-foreground">{i + 1}</span>
                    <span><b>{r.title}.</b> {r.detail}</span>
                  </li>
                ))}
              </ol>
            </div>
          )}

          {c.players.length > 0 && (
            <div>
              <h4 className="mb-1.5 font-medium">Spelare</h4>
              <ul className="space-y-1">
                {c.players.map((p, i) => (
                  <li key={i}><b>{p.name}:</b> {p.note}</li>
                ))}
              </ul>
            </div>
          )}

          {c.data_notes && <p className="text-xs text-muted-foreground">Om underlaget: {c.data_notes}</p>}

          <div className="flex items-center justify-between border-t border-border pt-2 text-xs text-muted-foreground">
            <span>AI-genererad – kontrollera mot statistiken.</span>
            {canGenerate && (
              <button className="flex items-center gap-1 hover:text-destructive" onClick={remove}>
                <Trash2 className="h-3.5 w-3.5" /> Ta bort
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function List({ title, items, tone }: { title: string; items: string[]; tone: string }) {
  if (!items.length) return null;
  return (
    <div>
      <h4 className={`mb-1.5 font-medium ${tone}`}>{title}</h4>
      <ul className="list-disc space-y-1 pl-5">
        {items.map((s, i) => <li key={i}>{s}</li>)}
      </ul>
    </div>
  );
}
