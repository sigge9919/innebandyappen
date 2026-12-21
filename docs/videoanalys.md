# Videoanalys i FloorballTactix

Videoanalysen kommer från analysappen (`sigge9919/workout`, mappen `innebandy/`) och är nu en del av FloorballTactix. Den använder samma inloggning, lag, spelare och matcher som resten av appen.

## Vad som finns

| Var | Funktion |
|---|---|
| Meny → **Videoanalys** (`/video`) | Lagets matcher med video, status och antal taggar. |
| Matchsidan → **Videoanalys** (`/games/:id/video`) | Ladda upp matchvideo (hela matchen eller en fil per period), se bearbetningsstatus och ange femmor. Femmorna kan hämtas från matchens kedjor eller kopieras från senaste analyserade match. |
| Taggning (`/games/:id/video/:videoId`) | Videospelare med kortkommandon, tidslinje med taggar och byten, knappsats med taggtyper, femma på plan, målvakt, spelsituation och synk av matchklockan. Detaljpanelen sparar direkt: för/emot, detaljval, spelare (bland de på plan), position på planskiss, klipp (±1 s, start/slut = nu, flytta taggen) och anteckning. |
| Videoanalys → **Taggar och klipp** (`/video/settings`) | Klipplängd före/efter, periodlängd, hur länge originalfiler sparas, egna taggtyper med tangent, färg, klipplängd, detaljfält och etikett. "Uppdatera befintliga klipp" respekterar manuellt justerade klipp. |

Kortkommandon i taggningen:

| Tangent | Funktion |
|---|---|
| Mellanslag | Spela/pausa |
| ← / → | −2 s / +2 s |
| Skift + ← / → | −5 s / +5 s |
| `,` / `.` | En bildruta bakåt/framåt |
| `[` / `]` | Långsammare/snabbare (0,25×–4×) |
| Bokstäver | Taggtyper (t.ex. S = skott, T = bolltapp) |
| 1–9 | Femma in på plan, 0 = ingen femma |
| Skift + 1–6 | Spelsituation: 5 mot 5, PP, BP, 4 mot 4, tom kasse vi/de |
| Ctrl/Cmd + Z | Ångra senaste taggen |
| Esc | Stäng detaljpanelen |

## Statistik från videotaggning

Varje match har en statistikkälla som väljs under **Videoanalys** för matchen eller i matchens efterhandsvy:

- **Livestatistik** (standard): det som registrerades under matchen.
- **Videotaggning**: matchens statistik räknas fram ur taggarna och ersätter livestatistiken i matchen, i lagstatistiken, trender, femmor och spelarstatistiken (även på spelarsidan och i spelarportalen).

Livestatistiken raderas aldrig. Den ligger kvar i `games.events` m.fl. och används igen om man byter tillbaka. Medan videotaggning är vald sparas inga ändringar av mål, skott, utvisningar eller spelarstatistik från matchsidan, så livedatan inte skrivs över.

Så räknas taggarna:

| Tagg | Blir |
| --- | --- |
| Skott, utfall Mål | Mål (skytt = spelaren, upp till två assist) |
| Skott, utfall Räddning | Skott på mål |
| Skott, utfall Utanför | Skott utanför |
| Skott, utfall Blockerat | Blockerat skott; för motståndarskott räknas vår blockerare |
| Skott utan utfall | Räknas inte (varnas i taggningen) |
| Utvisning | Utvisning med minuter (2, 2+2, 5, 10) |

Period, spelsituation (5 mot 5, PP, BP, 6 mot 5) och vilka som var på plan kommer från taggens sammanhang, så +/- och målvaktsstatistik räknas automatiskt. Kedjestatistiken knyts till den femma i matchuppställningen som bäst matchar spelarna på plan.

Alla övriga taggar (bollvinster, bolltapp, zoninträden, uppspel, tekningar m.m.) visas under **Videotaggar**: per match, i fliken Videotaggar under Statistik (lag och per spelare) och på spelarsidan. Bara matcher med videotaggning som källa räknas in.

### Skottkarta och skottzoner

Skottens position sparas när man klickar på planen i taggningen (x/y i meter, vårt lag anfaller åt höger). Skottkartan visar varje skott färgat efter utfall (mål, räddning, utanför, blockerat, utan utfall) och andelen skott per zon, med skott på mål, mål och målprocent per zon. Den finns i matchen, under Statistik → Videotaggar (hela laget, filtrerbar per spelare och för motståndarnas skott) och på spelarsidan. Motståndarnas skott speglas så att alla zoner jämförs åt samma håll.

Zoner: Målområdet, Slottet (inom ca 8,5 m från mållinjen och 4 m från mitten), Vänster/Höger kant, Centralt distans, Vänster/Höger distans (fram till mittlinjen), Bakom mål och Egen planhalva. Vänster/höger är sett från skytten. Skott utan position räknas i totalen men inte i zonerna; taggningen påminner om att klicka ut positionen.

I databasen: kolumnen `games.stats_source` (`live`/`video`) och RPC:n `video_stat_tags(game_ids)` som hämtar godkända taggar med position, spelare och på plan-spelare (RLS gäller).

## Behörighet

- Huvudtränare, assisterande tränare och statistikansvarig kan ladda upp, tagga och ändra. Databasen kräver samma sak (`is_coach`).
- Åskådare kan titta. Spelare har ingen åtkomst som standard.
- Sektionen **Videoanalys** finns i behörighetstabellen under Laginställningar.

## Databas

Migrationen `supabase/migrations/20261202210000_video_analysis.sql` är körd i Supabase-projektet **Apex Floorball**. Den lägger bara till nya tabeller (`videos`, `jobs`, `events`, `clips`, `event_types`, `game_lines` m.fl.), funktioner och en trigger på `teams` som ger nya lag standardtaggar och analysinställningar. Inga befintliga tabeller ändras.

- `events` är videoanalysens taggar. Livestatistiken från matchsidan ligger kvar i `games.events`.
- Femmorna för videoanalysen ligger i `game_lines` / `game_line_members`, eftersom databasen behöver dem som rader för att räkna fram vilka som var på plan. Matchens kedjor (`games.lines`) påverkas inte.
- Motståndarnas spelare finns inte i FloorballTactix, så spelarval och "på plan" gäller bara vårt lag. Taggar kan ändå markeras som "emot".

## Driftsättning av videotjänsten

Uppladdning, transkodning (ffmpeg) och uppspelningslänkar sköts av samma FastAPI-tjänst som analysappen använder (`innebandy/api` och `innebandy/worker` i `sigge9919/workout`). Den körs som en egen instans på Modal som pekar på Apex Floorball.

1. **Modal-secret.** Skapa en secret som heter `floorballtactix-video` (Modal → Secrets → Custom) med samma R2-värden som `innebandy-worker`, men Apex Floorballs Supabase (nyckeln är den publika, inte hemlig):
   ```
   STORAGE_BACKEND=s3
   S3_BUCKET=<samma bucket som idag går bra>
   S3_ENDPOINT=<...>
   S3_ACCESS_KEY_ID=<...>
   S3_SECRET_ACCESS_KEY=<...>
   S3_REGION=auto
   SUPABASE_URL=https://omqgeebgodhsvmvizjjv.supabase.co
   SUPABASE_ANON_KEY=sb_publishable_kj2QhQTVm80IrWklNczXpg_moxsvWcV
   ```
2. **Driftsätt.** Det görs av GitHub Actions i `sigge9919/workout` (`.github/workflows/floorballtactix-video.yml`), vid varje ändring i `innebandy/api` eller `innebandy/worker` och manuellt via *Actions → FloorballTactix – videotjänst på Modal → Run workflow*. Workflowen behöver repo-secrets `MODAL_TOKEN_ID` och `MODAL_TOKEN_SECRET` (Settings → Secrets and variables → Actions). Den kontrollerar `/health` och skriver adressen i körningens sammanfattning: `https://sigge9919--floorballtactix-video-api.us-east.modal.run`. Den befintliga analysappen (`innebandy-worker`) påverkas inte.

   Manuellt från en egen dator går det också:
   ```bash
   cd innebandy/worker
   MODAL_APP_NAME=floorballtactix-video \
   CORS_ORIGINS=https://floorballtactix.com,https://www.floorballtactix.com,http://localhost:8080 \
   modal deploy modal_app.py
   ```
3. **R2 CORS.** Lägg till `https://floorballtactix.com` och `https://www.floorballtactix.com` i bucketens CORS-policy (`AllowedOrigins`). `ExposeHeaders: ["ETag"]` måste finnas kvar.
4. **Webbappen.** `VITE_VIDEO_API_URL` står i `.env`. Netlify läser den vid bygget så länge samma variabel inte också är satt i Netlifys inställningar. Utan den visar videosidorna en varning, men femmor och taggtyper går att förbereda.
