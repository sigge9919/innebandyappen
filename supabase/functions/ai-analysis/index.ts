// Edge Function: ai-analysis
// JWT: PÅ – Supabase släpper bara igenom inloggade användare.
//
// Tar emot: { team_id, scope: 'game' | 'season' | 'player', game_id?, player_id?,
//             season_id?, title, stats, question? }
// Gör: kontrollerar att användaren är tränare i laget, låter Claude analysera
// statistiken och sparar analysen i ai_analyses (som användaren, så RLS gäller).
// Kräver secret ANTHROPIC_API_KEY (Supabase → Edge Functions → Secrets).

import Anthropic from "npm:@anthropic-ai/sdk@1.23.0";
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const MODEL = "claude-opus-5-5";
const MAX_STATS_BYTES = 300_000;
const MAX_QUESTION = 500;

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const SCOPES = ["game", "season", "player"] as const;
type Scope = (typeof SCOPES)[number];

/** Analysens form. Strukturerad utdata gör att appen kan visa den utan att tolka fri text. */
const ANALYSIS_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["summary", "key_numbers", "strengths", "improvements", "recommendations", "players", "data_notes"],
  properties: {
    summary: { type: "string", description: "3–5 meningar: helhetsbilden och det viktigaste att ta med sig." },
    key_numbers: {
      type: "array",
      description: "3–6 nyckeltal som bär analysen.",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["label", "value", "comment"],
        properties: {
          label: { type: "string" },
          value: { type: "string" },
          comment: { type: "string" },
        },
      },
    },
    strengths: { type: "array", items: { type: "string" }, description: "Det som fungerar, med siffror som stöd." },
    improvements: { type: "array", items: { type: "string" }, description: "Det som behöver bli bättre, med siffror som stöd." },
    recommendations: {
      type: "array",
      description: "2–5 konkreta åtgärder för träning eller nästa match.",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["title", "detail"],
        properties: { title: { type: "string" }, detail: { type: "string" } },
      },
    },
    players: {
      type: "array",
      description: "Spelare som sticker ut åt något håll. Tom lista om underlaget inte räcker.",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["name", "note"],
        properties: { name: { type: "string" }, note: { type: "string" } },
      },
    },
    data_notes: {
      type: "string",
      description: "Begränsningar i underlaget (få matcher, saknade taggar, skott utan position). Tom sträng om inga.",
    },
  },
} as const;

const SYSTEM = `Du är analytiker åt ett innebandylag och skriver för lagets tränare, på svenska.

Du får lagets statistik som JSON. Skriv en analys som en erfaren innebandytränare har nytta av:
- Utgå från siffrorna. Nämn de siffror som bär varje påstående och jämför gärna (mot motståndaren, mellan perioder, spelsituationer, femmor, zoner eller spelare).
- Prioritera det som går att påverka i träning och coachning framför att återberätta tabellen.
- Var ärlig om osäkerhet: med få matcher eller få händelser är skillnader ofta slump. Säg det hellre än att dra stora slutsatser.
- Innebandytermer: powerplay (PP, 5 mot 4), boxplay (BP, 4 mot 5), femma, slottet, målområdet, skott på mål, räddningsprocent. Situation "6v5" betyder att vi spelar utan målvakt, "5v6" att motståndaren gör det.
- Skott på mål inkluderar mål. Skottprocent = mål / skott på mål. +/- räknas bara i 5 mot 5.
- Spelare får nämnas vid namn. Var saklig och respektfull; det här kan läsas av spelarna.
- Hitta inte på siffror eller händelser som inte finns i underlaget.

Om tränaren ställt en fråga eller bett om ett fokus, låt den styra analysen.`;

const SCOPE_INTRO: Record<Scope, string> = {
  game: "Analysera den här matchen.",
  season: "Analysera lagets statistik över de matcher som ingår.",
  player: "Analysera den här spelarens statistik över de matcher som ingår, och jämför med laget där det är relevant.",
};

function supabaseAsUser(authHeader: string) {
  return createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false },
  });
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

const isUuid = (v: unknown): v is string =>
  typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Endast POST" }, 405);

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) return json({ error: "Saknar Authorization-header" }, 401);

    const apiKey = Deno.env.get("ANTHROPIC_API_KEY");
    if (!apiKey) return json({ error: "AI-analys är inte aktiverad: ANTHROPIC_API_KEY saknas i Supabase." }, 503);

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object") return json({ error: "Ogiltig förfrågan" }, 400);
    const { team_id, scope, game_id, player_id, season_id, title, stats } = body as Record<string, unknown>;
    const question = typeof body.question === "string" ? body.question.trim().slice(0, MAX_QUESTION) : "";

    if (!isUuid(team_id)) return json({ error: "team_id krävs" }, 400);
    if (!SCOPES.includes(scope as Scope)) return json({ error: "Ogiltig typ av analys" }, 400);
    if (scope === "game" && !isUuid(game_id)) return json({ error: "game_id krävs" }, 400);
    if (scope === "player" && !isUuid(player_id)) return json({ error: "player_id krävs" }, 400);
    if (typeof title !== "string" || !title.trim()) return json({ error: "title krävs" }, 400);
    if (!stats || typeof stats !== "object") return json({ error: "stats krävs" }, 400);
    const statsJson = JSON.stringify(stats);
    if (statsJson.length > MAX_STATS_BYTES) return json({ error: "Underlaget är för stort. Välj färre matcher." }, 413);

    const sb = supabaseAsUser(authHeader);
    const { data: auth, error: userError } = await sb.auth.getUser();
    if (userError || !auth.user) return json({ error: "Ogiltig eller utgången session" }, 401);

    // Bara tränare kan skapa analyser (det kostar pengar per anrop).
    const { data: isCoach, error: roleError } = await sb.rpc("is_coach", { tid: team_id });
    if (roleError || !isCoach) return json({ error: "Bara lagets tränare kan skapa AI-analyser" }, 403);

    const client = new Anthropic({ apiKey });
    const userText = [
      SCOPE_INTRO[scope as Scope],
      `Rubrik: ${title}`,
      question ? `Tränarens fråga/fokus: ${question}` : "",
      "Statistik (JSON):",
      statsJson,
    ].filter(Boolean).join("\n\n");

    let response;
    try {
      response = await client.beta.messages.create({
        model: MODEL,
        max_tokens: 16000,
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        output_config: { effort: "medium", format: { type: "json_schema", schema: ANALYSIS_SCHEMA } },
        system: SYSTEM,
        messages: [{ role: "user", content: userText }],
      });
    } catch (err) {
      if (err instanceof Anthropic.RateLimitError) return json({ error: "AI-tjänsten är upptagen just nu. Försök igen om en stund." }, 429);
      if (err instanceof Anthropic.AuthenticationError) {
        console.error("ai-analysis: ogiltig ANTHROPIC_API_KEY");
        return json({ error: "AI-tjänsten är felkonfigurerad (API-nyckeln godtas inte)." }, 503);
      }
      if (err instanceof Anthropic.APIError) {
        console.error("ai-analysis: API-fel", err.status, err.message);
        return json({ error: "AI-tjänsten svarade med ett fel. Försök igen." }, 502);
      }
      throw err;
    }

    if (response.stop_reason === "refusal") return json({ error: "AI:n kunde inte analysera det här underlaget." }, 422);
    if (response.stop_reason === "max_tokens") return json({ error: "Analysen blev för lång. Försök med färre matcher." }, 422);

    const text = response.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
    let content: unknown;
    try {
      content = JSON.parse(text);
    } catch {
      console.error("ai-analysis: kunde inte tolka svaret", text.slice(0, 500));
      return json({ error: "AI:n gav ett oväntat svar. Försök igen." }, 502);
    }

    const { data: row, error: insertError } = await sb
      .from("ai_analyses")
      .insert({
        team_id,
        scope,
        game_id: scope === "game" ? game_id : null,
        player_id: scope === "player" ? player_id : null,
        season_id: isUuid(season_id) ? season_id : null,
        title: title.slice(0, 200),
        question: question || null,
        content,
        model: response.model,
      })
      .select()
      .single();
    if (insertError) {
      console.error("ai-analysis: kunde inte spara", insertError);
      return json({ error: "Analysen kunde inte sparas" }, 500);
    }

    console.log("ai-analysis", scope, "tokens in/out", response.usage.input_tokens, response.usage.output_tokens);
    return json({ analysis: row });
  } catch (err) {
    console.error("ai-analysis error", err);
    return json({ error: "Internt fel" }, 500);
  }
});
