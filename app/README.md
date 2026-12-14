# SE Executive Grid Intelligence

An executive decision workspace for outages, substations, customer impact and restoration planning. It opens on a gallery of **Digital Experts / الخبراء الرقميون**. Each expert leads a team of AI specialists and calls the ones a question needs, in the open, before answering.

This app is separate from the multi-domain app in the parent [`/agent`](../) folder and does not replace or deploy over that publication.

## Run

```bash
cd se-executive-grid-intelligence
npm install
npm run dev              # http://127.0.0.1:5180
```

| Command | Purpose |
| --- | --- |
| `npm run build` / `npm run preview` | Production build in `dist/` and a local preview |
| `npm run build:offline` | One self-contained `dist-offline/index.html` (about 5 MB) that opens by double-click with no network: fonts, map boundaries, the MapLibre worker and logos are inlined |
| `npm test` | Vitest: geography, time zones, telemetry, KPIs, planner, orchestrator, expert |
| `npm run test:e2e` | Playwright journeys (first run: `npx playwright install chromium`) |
| `npm run lint` | oxlint |

Designed for 1920×1080 at presentation distance. The top bar holds text size (100/112/125%) and full-screen controls. The layout also adapts to laptops and phones. Arabic (RTL) is the default; append `?lang=en` or use the language button. The map is never mirrored.

Deep links: `#/` (Digital Experts), `#/experts/grid` (introduction), `#/experts/grid/chat` (chat workspace; also `asset`, `customer`, `planning`), `#/overview?region=riyadh`, `#/outages?ss=SS-RYD-247`, `#/planning?budget=7`, `#/wall`, `#/pack`, `#/architecture`.

## Two views: Today's report and With Digital Experts

The top bar switches between two views of the same outage records. Both share the clock (real time or replay), and switching clears the conversation. Choose with `?view=report` or `?view=experts`. People open on *Today's report*; automated browser and unit tests open on *With Digital Experts* unless the URL says otherwise.

- **Today's report / التقرير الحالي.** The page looks like the daily report that circulates today. It is a table of outages, substations and feeders by region, department and office, for yesterday and today to the clock, with four count tiles. The experts answer only what the table holds (`src/services/reportAnswers.ts`): what leads by count, rankings, an office or department, two-place comparisons and day totals. Everything else gets a limit worded as *This report only counts outages…*: customers interrupted, causes, durations, asset condition, costs, other periods, SAIDI/SAIFI, failure probability, forecasts and crews. Where the experts could answer, the limit says which one would. Outages, Response Planning, Executive Briefs, the command wall and the executive pack are hidden in this view.
  - **Slicing.** A full-width map shades provinces by outages (departments mapped to provinces with `DEPARTMENT_ADM1`). The map, tiles, table and expert share one slice: region, department or office, plus *Both days*, *Yesterday* or *Today*. Clicking a province narrows to its region, and clicking it again narrows to its busiest department. The list on the map, the table rows and the breadcrumb drill or step back. Table columns sort by clicking their headers. *Ask … about …* hands the slice to the expert. Unscoped rankings and counts follow the slice, and an answer about one place moves the page to it.
- **With Digital Experts / مع الخبراء الرقميين.** This is the full app. The overview adds an *Office watch* that ranks offices by customer-minutes today and notes which office leads by count alone. Questions that name an office or department, or ask about customer-minutes, recurring trips or office costs, are answered from the outage records (`src/services/officeAnswers.ts`). Each expert reads them their own way:
  - Faisal compares offices, drills from region to department to office, and separates the acute incident from the chronic one.
  - Omar gives customers interrupted, customer-minutes, customers still off, the longest outage and the critical facilities affected.
  - Noura gives recorded causes, repeat feeders and each substation's insulator pollution and washing.
  - Sarah prices insulator washing, silicone coating and polymer replacement against the salt outages they would have prevented over the last 12 months, within the current budget and at SAR 5M against 7M.

  Everything else goes to the reference engine as before. The national concern answer adds one point on the chronic cluster. The model can call `get_office`, `list_outage_events` and `rank_offices`, and the grounding check covers them.

Today's story: by count, Al Khobar leads with an early-morning cluster of salt flashovers on coastal feeders, all restored within the hour. Riyadh North has fewer outages, but its six feeders from the Riyadh North 247 trip are still off, with a hospital on backup, and it leads on customer-minutes. The report alone points at Al Khobar. The experts show that Riyadh North is today's emergency and Al Khobar is a recurring problem that needs a programme.

### Names and figures across the two views

- **One spelling.** Grid substations and provinces use the office register's spelling: Riyadh North 247, Riyadh East 305, Riyadh South 412, Alkharj 021, Ad Dammam 077, Al Khobar 052, Alhufuf 045, Almadinah Central 091, Buraydah 033, Unayzah 008, Khamis Mushayt 015 and Albaha 005, and the provinces Qassim, Almadinah, Northern Frontier, Albaha and Aljouf. A unit test (`src/data/names.test.ts`) fails if a reference name stops matching an office, department or region. The earlier spellings (North Riyadh 247, Al-Khobar, Al-Ahsa, Northern Borders and so on) are still understood in questions.
- **Al Khobar on both views.** After the morning cluster, Al Khobar 052 turns elevated (amber) with the reason "17 feeder trips today from insulator salt, all restored", read from the Al Khobar office records at the clock. Before the cluster it is normal. Grid substations needing attention therefore read 7 of 26 at the default clock. The national concern answer's cluster point names the substation, and its popover and investigation page link to *Why does Al Khobar keep tripping?*. Connections off (18,047 nationally, 13,032 at Riyadh North 247) do not change.
- **Two kinds of substation.** With Digital Experts counts the 26 monitored **grid substations**; its region bubbles show how many need attention. Today's report counts **distribution substations** with at least one outage; its bubbles and shading show outages. The tiles, legends and answers say which is which.

### Outage records (`src/data/synthetic/`)

The organisation and the outage history are generated, deterministically, and are not records of any utility.

- `org.ts`: four operating regions, 19 departments and 125 offices, each with its customers (rounded to hundreds, about 10.6 million in total), feeders (about 2,100 customers each), substations (about 11 feeders each) and a coastal flag.
- `events.ts`: one record per feeder outage for the 365 days behind the clock, plus today up to the clock. Each record has the office, substation, feeder, start, duration, customers on the feeder and cause (insulator salt contamination, cable, overload, transformer, equipment, animal, third party, or dust/wind/rain). Each calendar date has its own seed. National volume runs at about 24–42 outages a day with a summer peak. Coastal offices carry seasonal salt risk, and Al Khobar carries a recurring cluster. Today adds the scripted Al Khobar early-morning cluster. The reference incidents are read from the snapshot's interruption records at the clock, so customers still off match the reference network exactly. Other outages from today appear once restored.
- `day.ts`: aggregates for any window, from office to department, region and national. Also substation insulator condition (pollution class, insulator type, days since washing, trips in 30 days) and costed options. The condition ranking is an operating priority, not a probability.

## Digital Experts

- **Home** (`#/`). Search, filter by Operations, Assets, Customers or Planning, and pick an expert. Four experts can be opened. Field Operations and Demand Forecasting are listed as *Available on request* and cannot be opened.
- **Introduction** (`#/experts/:id`). The expert's portrait, what it covers and its team of specialists. *Continue* opens the chat.
- **Chat workspace** (`#/experts/:id/chat`). A wide conversation with a large composer, voice input and *Listen*. Each answer starts with a plan line ("Calling Asset Diagnostics…") and a strip showing the specialists at work. The strip collapses into a summary when they finish, and *Show team* opens their full graph. Answers carry inline cards where useful: a mini map, telemetry charts, a plan summary, the executive brief and *Open substation report*. *Context* shows or hides the right panel with KPIs, a mini map, priority insights and the current scope.
- **One expert, one team.** `planTeam` (`src/services/team.ts`) maps each question type to the specialists it needs and keeps only those on the expert's team. A cause question calls the Orchestrator and Asset Diagnostics. *What should we do?* (or *ماذا نفعل؟*) and *Prepare my executive brief* run the full team and answer from the validated recommendation. Focused questions run a shorter pass. With a language model connected, the model's own tool calls light up the matching specialists. *Run investigation* on the AI Operations Team remains as a shortcut.
- **Scope and handoffs.** The Asset Health, Customer Impact and Restoration Planning experts answer within their field. A question outside it is handed with one click to the expert who owns the topic, carrying the question across (`src/services/routing.ts`): a budget question asked to Noura goes to Sarah, a DGA question asked to Omar goes to Noura, and anything without an owner goes to Faisal. A question no expert can place offers the expert whose subject it is. Crew and forecast questions name Khalid or Mei, who are available on request. Routing is decided locally, never by the model.
- **One conversation per expert.** Each expert keeps its own thread and memory: opening Omar after talking to Faisal shows Omar's greeting, and Faisal's thread is intact when you return. The workspace scope (clock, substation, region, budget and any investigation run) is shared by all experts. A handoff opens the receiving expert's thread with a line such as *Handed over from Noura, Asset Health Expert* before the question is answered there; nothing else is carried across. *New conversation* clears only the current expert's thread. On the other pages the side panel shows the selected expert's thread, and *Open chat* returns to the workspace.
- **Portraits.** The six expert portraits (`src/assets/experts/`) are AI-generated for this build and do not depict any real person.

## How the expert understands and answers

Questions are parsed, routed to an answer family and composed into a short reply. The same pipeline serves English and Arabic.

- **Parsing** (`src/services/nlu.ts`). Picks out substations (by id, name or number, with partial names such as "Jeddah"), transformers (including "transformer B" in the current context), feeders, regions, facilities, metrics, rankings ("top 3", "lowest"), comparisons, counts, trends and times ("at 13:00", "two hours ago", "الساعة ١٢"). Gulf dialect is normalised first (وش، ليش، الحين، طاح). Small typos are corrected against the grid vocabulary ("substaton", "higest loadng").
- **Families** (`src/services/families.ts`). *rank*, *compare*, *metric at a time*, *trend*, *asset detail* and *count* sit alongside the existing situation, cause, customer, restoration and planning answers. A two-part question ("Why did it trip and when will customers be restored?") is split and answered part by part. A name that matches two assets gets a clarifying question with one-tap answers. Out-of-scope requests (crew dispatch, weather, billing, forecasts, SAIDI/SAIFI) get an honest limit and the nearest questions the expert can answer.
- **Composition** (`src/services/compose.ts`). The reply leads with the direct answer, then two or three supporting facts; longer answers fold behind *Tell me more*. Each persona has its own openers, and phrasing varies across turns. One *Observation from the snapshot* is added when a check finds something the question did not ask about: a transformer above 90% or its alarm, a DGA caution, a facility on backup, a region with under 5% reserve. Observations are not repeated within a conversation and are not predictions.
- **Follow-ups and provenance.** Suggested next questions are built from the answer (for example *Compare Riyadh North 247 with Riyadh East 305* after a ranking). *How I know* lists the specialists, the data queries, the evidence identifiers and the snapshot version, plus notes where they apply (the health index is a heuristic, MW uses a 0.95 power factor, trends are straight-line). It shows no confidence percentage.

- **History and charts** (`src/domain/history.ts`, `src/services/historyAnswers.ts`). Each expert holds 12 months (365 days) of daily reference history with a Saudi seasonal profile: outages by cause and region (Faisal); daily peak top-oil and loading per transformer, monthly health index, trips and DGA samples (Noura); interrupted connections, customer-hours, critical-facility events and restoration time (Omar); monthly spend against allocation, actions approved and daily peak demand (Sarah). The history is deterministic, follows the displayed calendar and takes today from the live snapshot, so today's figures always match the rest of the app. Questions can name a window in English or Arabic: *last 30 days*, *this week*, *last month*, *last quarter*, *this year*, *last 12 months*, a month (*in June*) or a season (*summer*, *winter*). Chart words (*chart*, *plot*, *graph*, *رسم بياني*) or a trend over a window draw an inline chart under the answer: days up to 45 days, weeks up to six months, then months. Without a chart word the answer gives the figures and offers *Show this as a chart*. Follow-ups such as *Break it down by cause* or *by region* reuse the last query. Answers state the total, the peak, today against the same-month average and the summer/winter difference. When today is far from the seasonal norm, the answer says so plainly (in Real time in November: "Today's 92.4 °C is 40.9 °C above the November average daily peak"). Nothing beyond 12 months is held: *the last 2 years* or *year on year* gets an honest limit. *How I know* names the source, for example *Asset history (reference data, 12 months)*.

`src/services/questionBank.test.ts` holds 99 English and Arabic questions (paraphrases, dialect, typos, multi-part, ambiguous, history, charts and out-of-scope). Each names its expected family and, where it applies, an entity and a figure. The test requires at least 90% to reach the right family (currently 100%). It also requires every figure in every answer to trace to the snapshot or a tool result, and every out-of-scope question to get an honest limit with somewhere to go next.

## Connecting a language model

Without configuration, the Digital Expert answers with the local engine (`src/services/expert.ts`). To use a model, set these three server-side variables. Any OpenAI-compatible chat completions endpoint works, for example a Cloudera AI Inference endpoint ending in `/v1`:

| Variable | Example |
| --- | --- |
| `EXPERT_BASE_URL` | `https://<inference-host>/namespaces/serving-default/endpoints/<name>/v1` |
| `EXPERT_MODEL` | the served model id |
| `EXPERT_API_KEY` | the endpoint token |

**Azure OpenAI.** Azure is detected from the host (`*.openai.azure.com` or `*.cognitiveservices.azure.com`). The proxy then authenticates with an `api-key` header and sends `max_completion_tokens`. Either form of base URL works:

| Form | `EXPERT_BASE_URL` | `EXPERT_MODEL` |
| --- | --- | --- |
| v1 (preferred) | `https://<resource>.openai.azure.com/openai/v1` | the deployment name, e.g. `gpt-4.1` |
| Resource root | `https://<resource>.openai.azure.com` | the deployment name; the proxy calls `/openai/deployments/<name>/chat/completions?api-version=…` (`EXPERT_API_VERSION`, default `2024-10-21`) |

`GET /api/expert` reports only whether a model is configured and its name, never the endpoint or the key.

Put them in Cursor secrets (Cloud Agents > Secrets), in the hosting environment, or in an uncommitted `.env.local` for `npm run dev`. They are read only by `api/expert.ts`, which `vite dev`/`vite preview` mount at `/api/expert`. The key never reaches the browser.

How an answer is produced:

1. The browser sends the question, the last six exchanges, a compact situation summary with the asset glossary, and the tool schemas to `/api/expert`. The proxy validates the request, adds a guard prompt and streams the model's reply back.
2. When the model requests a tool, the browser runs it against the snapshot and returns the result, and the matching specialist lights up in the team strip. Alongside the incident-level tools there are fine-grained ones, each mapped to a specialist: `list_substations`, `get_transformer_telemetry` (now, at an earlier time, hourly trend), `get_feeder`, `list_incidents`, `compare_regions`, `get_event_timeline`, `what_if_second_trip`, `what_if_plan` and `list_facilities` (`src/services/llmTools.ts`). Five history tools cover the 12-month reference data: `get_outage_history`, `get_asset_history`, `get_customer_history`, `get_budget_history` and `get_demand_history` (days up to 365 or a named period, time buckets or a breakdown, optional region, substation or transformer). The model writes only the narrative; any chart is drawn locally from the same query, so the figures in the text and the chart agree.
3. Before the answer is accepted, every figure in the model's text is checked against the tool results, and every asset identifier must exist in the snapshot. Arabic digits are normalised. If anything cannot be matched, the local answer is shown instead, and the chip under the answer says which happened. Honest limits and clarifying questions are always answered locally.
4. On timeout, error or a missing configuration, the local engine answers. The header shows the model id only while a model is in use.

To try the model path without a real endpoint:

```bash
node scripts/mock-llm.mjs   # http://127.0.0.1:5199/v1, token "mock-key"
EXPERT_BASE_URL=http://127.0.0.1:5199/v1 EXPERT_MODEL=mock-llm EXPERT_API_KEY=mock-key npm run dev
# Azure request shape against the same mock (api-key header, max_completion_tokens):
EXPERT_PROVIDER=azure EXPERT_BASE_URL=http://127.0.0.1:5199/openai/v1 EXPERT_MODEL=gpt-4.1 EXPERT_API_KEY=mock-key npm run dev
```

The mock picks the most specific tool for the question and answers from its output. `GET http://127.0.0.1:5199/__last` shows the shape of the last request (path, auth style, token fields), never the key.

The offline single file (`file://`) has no server, so it always uses the local engine.

## Executive features

- **Voice.** The microphone in the expert input listens in Arabic (ar-SA) or English (en-US), and 🔊 reads an answer aloud. Both use the browser's Web Speech API and are hidden when it is unavailable.
- **Map-first Overview** (`#/overview`). The map spans the dashboard. The AI Operations Team, Priority Insights and the Digital Expert sit in a row underneath; other pages keep them in the side panel.
- **Robot specialists.** Each of the seven agents has its own robot. A robot dims while queued, animates while working with a live activity line ("Comparing top-oil with alarm and trip settings"), and shows a badge when done, failed or blocked.
- **Paced investigations.** A full run takes about 19 seconds: context gathering, three specialists in parallel, response planning, validation and the executive brief. The team header shows the current phase, a progress bar and elapsed time. Append `?pace=0.25` to the URL for a run four times faster (used by the browser tests).
- **Substation investigation window.** Clicking a substation on any map opens a window where five specialists work on that substation for about 6 seconds, then a report: executive findings, transformer temperatures and loading trends, feeder connectivity, customer impact, events, response options and supporting evidence. *Skip to report* jumps ahead, *Run full investigation* starts the seven-agent run, and Esc closes it. Every figure comes from `src/domain/substationReport.ts`, built on the same functions as the rest of the app. The pacing is presentational; the data calls are not.
- **Zoom and globe.** The map zooms freely with the wheel or the +, − and fit buttons (bottom left). Zoomed out, it turns into a globe with the neighbouring countries and sea labels; below the Kingdom's own scale only the red halos of interrupted substations remain. On first opening With Digital Experts in a session, the map flies in from the globe (not under reduced motion or automated browsers, and not with `?intro=0`). A callout next to the busiest region names today's worst substation and its connections off, and hovering a province shows its incidents, connections off and substations needing attention.
- **3D map.** The 3D button tilts the map. Regions rise by interrupted connections, substations become columns by loading, and feeders show animated flow.
- **What-if.** On Response Planning, *What if TX-RYD-247-B also trips?* shows its loading and estimated top-oil temperature against alarm and trip settings, plus current against post-trip interruptions. The heat slider and the demand assumption change the result. It is an indicative steady-state calculation, not a protection study and not a likelihood.
- **Command wall** (`#/wall`, monitor button in the top bar). A full-screen view for a control-room display with KPIs, the map, a ticker and an automatic regional tour. Esc exits.
- **Executive pack** (`#/pack`, or *Present executive pack* on Executive Briefs). Five 16:9 slides built from the current snapshot. Navigate with the arrow keys; print to save as PDF.
- **Technology Architecture.** An animated view of the Cloudera data and AI path behind the app. Click a node for its role. Source systems are labelled *Target integration*: this build reads the reference snapshot, not those systems.
- **Clock.** The app opens in **Real time**: the clock shows this device's date and Riyadh time and advances second by second, and every incident, telemetry and briefing time moves with it, so the operating day reads as happening now. Real time keeps running for up to three hours after opening. **Replay** in the top bar returns to the reference day (12 August 2026, 12:00–15:30 AST) with play, scrub and speed controls; scrubbing, pressing play or starting a presenter story switches to Replay automatically. Add `?clock=replay` to the URL to open in Replay. Automated browser tests always open in Replay.
- **Motion.** The wind button in the top bar turns off animations; the system reduced-motion setting is also respected.
- KPIs count up, show a 6-hour sparkline and the change against one hour earlier. Active incidents show a restoration countdown.

## Presenter walkthrough

Open the presenter bar with the clapperboard button in the top bar and pick a story: **Riyadh transformer trip** (the full journey below), **Jeddah cable fault** or **Abha dust storm**. Use ▶ to autoplay, or step with ‹ › (or the arrow and PageUp/PageDown keys). ↺ resets the session and clock. The captions button shows the narration in large text, and the speaker button reads it aloud; autoplay waits for the narration to finish. Each step highlights the part of the screen it talks about.

1. **National situation** (12:55 AST). Show the four KPIs; each ⓘ explains its definition. Point out the Riyadh stress notice: demand is 220 MW above forecast and regional capacity is 380 MW lower.
2. **A transformer trips.** The clock replays through 13:05 AST, when TX-RYD-247-A at Riyadh North 247 trips. Six feeders and 13,032 connections lose supply, including a hospital on one of its two feeders.
3. **Drill into Riyadh.** The map flies Kingdom → Riyadh → Riyadh North 247. A popover shows loading, interruptions and health. Clicking the marker opens the substation investigation window.
4. **Substation investigation.** Walk through:
   - load against the 90% policy limit;
   - top-oil temperature crossing the alarm and trip thresholds;
   - the one-line diagram with tripped and planned-outage units;
   - the staged timeline (observation → detection → investigation → recommendation → response);
   - the hospital on dual feeders.

   The cause is presented as a *suspected driver* until inspection confirms it.
5. **Ask the expert.** "What should I be concerned about right now?" The answer leads with Riyadh North 247 and closes on the Al Khobar cluster, naming Al Khobar 052 as the grid substation flagged for it. Then try follow-ups such as "why?", "what about the other option?" or "this substation". Every answer shows the scope it used.
6. **The operations team investigates.** The run takes about 19 seconds. The expanded graph shows the orchestrator, then topology, diagnostics and customer impact in parallel, then planning, validation and briefing. Click any node to see its tool inputs, findings and evidence.
7. **Compare options.**
   - At SAR 5M, two load transfers plus the mobile substation restore all 13,032 connections within 12 h. 9,567 connections stay exposed to a second trip.
   - At SAR 7M, the plan also removes that exposure.
   - At SAR 10M, the screen explains that the extra budget buys nothing more.
   - Try +8% demand: the transfers lose headroom.
8. **What if the second transformer trips?** The what-if opens, then heat and demand rise and TX-RYD-247-B approaches its trip setting.
9. **Brief and action.** The bilingual brief can be printed or downloaded. "Assign for operational review" records a local action (`ACT-###`).

Optional drill: in the expanded agent view, choose a *failure drill* (for example *Diagnostics · permanent*) and re-run. The failed step blocks the recommendation. Change the budget or the substation after a run and the result is marked stale.

## What the app does and does not do

- The office register and its outage records are generated (see *Outage records*). Customer-minutes and customer interruptions per 1,000 customers are operating measures, not SAIDI or SAIFI. Avoided outages for an option are planning estimates from last year's salt outages, not guarantees.
- All operational data is a coherent reference snapshot (`src/data/snapshot.ts`, version `OPS-2026.08.12-1430`). There are no SCADA, OMS, GIS or CIS integrations.
- The Digital Expert runs locally against that snapshot, or through a configured language model whose figures must match the snapshot tools (see *Connecting a language model*). Neither has access to live systems.
- The Technology Architecture tab shows the target Cloudera design. Only the snapshot, the tools, the agent orchestration and the optional model call run in this build.
- Substation, feeder, transformer and incident identifiers are illustrative. They are not a verified inventory of Saudi Electricity assets.
- "Assign for operational review" only stores a record in the browser (localStorage). It does not authorise or trigger breaker operations, switching, crew dispatch or customer communications.
- Load-transfer figures are indicative headroom calculations, not switching plans. MVA ratings are converted to MW only with the stated 0.95 power factor.
- The health index is a weighted heuristic, not a failure probability. The app shows no confidence percentages and no SAIDI/SAIFI.
- The 12-month history behind charts and trend answers is reference data generated deterministically from the snapshot's assets and a Saudi seasonal profile. It is not an extract of historical OMS or SCADA records. Today's values always come from the operating snapshot.
- Timestamps are stored in UTC and displayed in Asia/Riyadh (AST, UTC+3).

## Provenance

| Item | Source |
| --- | --- |
| Office register and outage records (`src/data/synthetic/`) | Generated for this build. Office names follow common romanisations, and Arabic names are given only where the spelling is settled. |
| Neighbouring countries | [Natural Earth](https://www.naturalearthdata.com/) via `world-atlas` (public domain), built into `src/data/geo/neighbours.json` by `scripts/build-neighbours.mjs`. Context only: no data or assets are drawn outside the Kingdom. |
| Region boundaries | [geoBoundaries](https://www.geoboundaries.org/) gbOpen SAU ADM1 (OpenStreetMap contributors, Wambacher), ODbL 1.0, simplified. Attribution is shown on the map. |
| Logos (`src/assets/brand/`) | Saudi Electricity wordmarks taken from the public site se.com.sa for this reference build. Replace them with the official brand-kit files before external distribution. No logo was redrawn or invented. |
| Typeface | IBM Plex Sans Arabic via `@fontsource` (SIL OFL), bundled locally |
| Map renderer | MapLibre GL JS (BSD-3). An SVG renderer from the same boundaries is used when WebGL is unavailable. |
| Agent graph | React Flow (`@xyflow/react`, MIT) |
| Expert portraits (`src/assets/experts/`) | AI-generated for this build. They do not depict any real person. |
| Palette | `#0066CC`, `#001F5E`, `#1FBC8E`, `#E6F2FF`, `#F5F6F9`, `#E6E9EF`. Amber and red are reserved for severity. |

"Powered by Cloudera" appears once, in the navigation rail. The app makes no endorsement or compliance claims on behalf of Saudi Electricity.

## Layout

```
src/data         office register and outage records (synthetic/), reference snapshot, ADM1 GeoJSON
src/domain       types, time (Asia/Riyadh), network/thermal model, analytics, planner
src/services     typed tools, agent orchestrator, team planner, Digital Expert
src/app          store, controllers, shell, i18n
src/features     map, report (Today's report and Office watch), agents, expert, voice, substation, planning (what-if), briefs, presenter
src/pages        Digital Experts, Expert introduction, Expert workspace, Overview,
                 Outages & Substations, Response Planning, Executive Briefs,
                 Technology Architecture, Command Wall, Executive Pack
api              server-side model proxy (/api/expert)
e2e              Playwright journeys
scripts          screenshot and offline-check helpers
```
