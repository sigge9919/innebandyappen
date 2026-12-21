# AI-analys av statistiken

Tränare kan låta Claude (Anthropic) analysera statistiken och få en sammanfattning, nyckeltal, styrkor, förbättringsområden, konkreta rekommendationer och spelare som sticker ut. Man kan skriva en egen fråga eller ett fokus, t.ex. "Hur fungerar vårt powerplay?".

Finns på tre ställen:

- **Matchen** (efter matchen): sektionen AI-analys.
- **Statistik → AI-analys**: hela säsongen eller det urval av matcher som är filtrerat.
- **Spelarsidan** (och spelarportalen): spelarens säsong jämfört med laget.

Underlaget är samma siffror som visas i appen, inklusive videostatistik, videotaggar och skottzoner för matcher där videotaggning är vald som statistikkälla. Spelarnas namn och tröjnummer skickas med; interna id:n gör det inte.

## Behörighet

- Bara tränare (huvudtränare, assisterande, statistiktränare) kan skapa och ta bort analyser.
- Alla i laget ser match- och säsongsanalyser. Spelaranalyser ser tränarna och spelaren själv.
- Analyserna sparas i tabellen `ai_analyses` och visas igen utan ny kostnad. Den senaste analysen för samma urval visas; nya matcher ger ett nytt urval.

## Teknik

- Edge-funktionen `supabase/functions/ai-analysis` (JWT krävs) kontrollerar att användaren är tränare, anropar Claude Opus 5.5 med strukturerad utdata och sparar resultatet som användaren (RLS gäller). Om Opus avböjer en förfrågan provar API:t automatiskt en annan modell (server-side fallback).
- Underlaget byggs i `src/lib/ai/statsPayload.ts`; visningen i `src/components/ai/AiAnalysisCard.tsx`.
- Migration: `supabase/migrations/20261222090000_ai_analyses.sql`.

## Aktivera

1. Skapa en API-nyckel på https://platform.claude.com (Settings → API keys).
2. I Supabase-projektet: **Edge Functions → Secrets** → lägg till `ANTHROPIC_API_KEY` med nyckeln.

Utan nyckeln svarar funktionen att AI-analys inte är aktiverad. Kostnaden är normalt runt en till ett par kronor per analys, beroende på hur många matcher som ingår.
