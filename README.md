# Krikbuzz Live

A real-time, mobile-first cricket match centre powered by native WebSockets, Redis Pub/Sub, deterministic cricket scoring, over predictions, AI-moderated fan chat, and grounded AI commentary/Q&A.

- **Live Demo:** `[Live Demo URL — https://krikbuzz-live-production-01.up.railway.app]`
- **Stack:** Node.js (Express, CommonJS, native `ws`, Mongoose, `ioredis`), MongoDB Atlas, Upstash Redis, React + Vite + plain CSS, Gemini + Groq REST APIs via built-in `fetch`

---

## Standout & Bonus Features

- **Tiered Gemini + Groq Fallback with 30s Cooldown:** Light tasks (moderation, ball commentary) use `gemini-3.5-flash-lite`; heavy tasks (Ask the Match, innings summary) use `gemini-3.8-flash`. On HTTP `429`/`503`, timeout, or missing key, traffic routes automatically to Groq (`openai/gpt-oss-20b`), with a 30-second per-model cooldown to avoid stalling requests during spikes.
- **Two-Stage English + Hinglish AI Moderation:** Fast local word-boundary regex (`<1ms`) blocks obvious English and Hindi/Hinglish abuse before spending LLM quota, followed by light-tier AI JSON classification that blocks subtle harassment while allowing passionate cricket banter (`"Kya shot hai! Jeetega India!"`).
- **Zero-Hallucination Deterministic Stats Engine:** All batter, bowler, over, leader, and run-rate figures are computed directly from stored MongoDB balls in JavaScript before calling the LLM. Unrecorded facts (toss, venue, weather, bowling speeds, career stats) are politely refused.
- **Upstash Redis 2-Instance Pub/Sub (G1):** Every real-time event (`ball`, `leaderboardUpdate`, `chat`, `commentaryUpdate`, `inningsSummary`) publishes to `krikbuzz:realtime`, allowing multiple instances behind a load balancer to fan out updates in sub-second latency.
- **Bonus — Voice "Ask the Match" + Text-to-Speech:** Native Web Speech API microphone input (`en-IN`) with live transcript, auto-submit on speech end, and `"Read answer"` playback via `speechSynthesis`.
- **Bonus — PWA + Offline Scorecard:** Installable web app (`manifest.webmanifest`, `sw.js`, `icon.svg`) caching the app shell and live match APIs, backed by `localStorage` (`krikbuzz_offline_cache`) with a clear Offline Mode banner.
- **Bonus — Wicket Push Notifications:** Header **Wicket Alerts** toggle using the Service Worker Notification API (with in-app animated `WICKET!` banner and browser fallback) triggered on every live wicket delivery.
- **Live "Simulate Offline" Reconnect Tester:** Built-in toolbar toggle lets anyone pause the WebSocket, miss live balls, and reconnect with `?since=<seq>` to watch gapless replay catch up live.

---

## Feature Status

| ID | Feature | Status | Notes |
| --- | --- | --- | --- |
| **M1** | Auth & Roles (`fan` / `admin`) | Working | `bcryptjs` + JWT; public signup always forces `role: "fan"`; seeded admin |
| **M2** | Match Engine, Looping Simulator & Exact Scorecard | Working | 5-over looping `demo` match; atomic monotonic `seq` across `matchRound` loops |
| **M3** | Native WebSocket Hub & Gapless Reconnect Replay | Working | Buffer-then-drain `?since=<seq>` replay, capped backoff, heartbeat |
| **M4** | Over Predictions & Live Leaderboard | Working | DB unique index per round/over, locks on first ball (incl. wide/noball), 10/3/0 scoring |
| **M5** | Real-Time Fan Chat, Rate Limit & AI Moderation | Working | Sliding-window 5 msg / 10s (`429`) checked before AI moderation (`422`) |
| **M6a** | Async Grounded AI Ball Commentary | Working | Non-blocking, skips LLM when 0 clients connected, `2.5s` spacing |
| **M6b** | Grounded "Ask the Match" Q&A | Working | Cites exact JS-computed stats, refuses unrecorded data |
| **M7** | Mobile-First UI Polish & Accessibility | Working | ARIA tablist + arrow keys, `aria-live`, `:focus-visible`, team colors, SVG icons |
| **G1** | Multi-Instance Redis Pub/Sub Scaling | Working | `ioredis` dual pub/sub clients + automatic local fallback |
| **G2** | 3-Highlight AI Innings Summary | Working | Generated async on `inningsComplete` with `Latest` / `Previous` selector tabs |
| **B1** | Voice "Ask the Match" + TTS | Working | Web Speech API (`en-IN`) + `speechSynthesis` |
| **B2** | PWA + Offline Scorecard | Working | `sw.js` (`Cache-Control: no-cache`) + `localStorage` fallback banner |
| **B3** | Push Notifications for Wickets | Working | Header toggle + SW notifications + in-app live toast |

---

## Required API & WebSocket Contract

| Method / Protocol | Endpoint | Auth | Status Codes & Shape |
| --- | --- | --- | --- |
| `GET` | `/api/health` | Public | `200` `{ "status": "ok" }` |
| `GET` | `/api/status` | Public | `200` `{ status, realtimeBus, ws }` |
| `POST` | `/api/auth/signup` | Public | `201` `{ token, user }` (forced `fan`), `400`, `409` |
| `POST` | `/api/auth/login` | Public | `200` `{ token, user }`, `400`, `401` |
| `GET` | `/api/auth/me` | Bearer | `200` `{ user }`, `401` |
| `GET` | `/api/auth/admin-check` | Admin | `200` `{ ok: true, role: "admin" }`, `401`, `403` |
| `GET` | `/api/matches` | Public | `200` `{ matches: [{ ..., scoreboard }] }` |
| `GET` | `/api/matches/:id/balls?since=<seq>` | Public | `200` `{ balls }` (`seq > since`), `400`, `404` |
| `POST` | `/api/matches/:id/simulate` | Admin | `201` `{ ball, scoreboard }`, `401`, `403`, `404` |
| `POST` | `/api/matches/:id/predictions` | Bearer | `201` `{ prediction }`, `400`, `401`, `404`, `409` |
| `GET` | `/api/matches/:id/predictions/me` | Bearer | `200` `{ predictions }`, `401`, `404` |
| `GET` | `/api/matches/:id/leaderboard` | Public | `200` `{ leaderboard }`, `404` |
| `GET` | `/api/matches/:id/chat` | Public | `200` `{ messages }`, `404` |
| `POST` | `/api/matches/:id/chat` | Bearer | `201` `{ message }`, `400`, `401`, `404`, `422`, `429` |
| `POST` | `/api/matches/:id/ask` | Public | `200` `{ answer, grounded, source }`, `400`, `404` |
| `GET` | `/api/matches/:id/summaries` | Public | `200` `{ summaries }`, `404` |
| `WS` | `/ws?matchId=<id>&since=<seq>` | Public | `connected`, `ball` (`replay: true/false`), `leaderboard`, `chat`, `commentary`, `innings_summary`, `error` (close `1008`) |

---

## Test Credentials

- **Admin Account (auto-seeded on startup):**
  - Email: `admin@krikbuzz.live`
  - Password: `AdminPassword123!`
  - *(Configurable via `ADMIN_EMAIL` and `ADMIN_PASSWORD` in `server/.env`)*
- **Fan Account:** Sign up with any email and password (minimum 6 characters) via the **Log In → Sign Up** modal. Public signup always forces `role: "fan"`.

---

## Local Setup

1. **Install dependencies:**
   ```bash
   npm install --prefix server
   npm install --prefix client
   ```
2. **Configure environment variables:**
   Copy `server/.env.example` to `server/.env` and fill in your credentials:
   ```env
   PORT=5000
   NODE_ENV=development
   MONGODB_URI=your_mongodb_atlas_uri
   JWT_SECRET=change_me_to_a_long_random_string
   ADMIN_EMAIL=admin@krikbuzz.live
   ADMIN_PASSWORD=AdminPassword123!
   GEMINI_API_KEY=your_gemini_api_key
   GROQ_API_KEY=your_groq_api_key
   GEMINI_LIGHT_MODEL=gemini-3.5-flash-lite
   GEMINI_STRONG_MODEL=gemini-3.8-flash
   GROQ_FALLBACK_MODEL=openai/gpt-oss-20b
   REDIS_URL=your_upstash_rediss_url
   DISABLE_SIMULATOR=false
   ```
   *(If `REDIS_URL` is omitted, the server automatically runs in single-instance `local` bus mode.)*

3. **Run development servers:**
   ```bash
   # Terminal 1 (Backend on :5000)
   npm run dev:server

   # Terminal 2 (Frontend on :5173 with /api and /ws proxy)
   npm run dev:client
   ```

4. **Production single-URL build & start (Railway):**
   ```bash
   npm run build
   npm start
   ```

5. **Run two instances locally with Redis Pub/Sub (G1):**
   ```bash
   # Terminal 1 (Instance A with simulator)
   PORT=5000 DISABLE_SIMULATOR=false npm start

   # Terminal 2 (Instance B subscriber-only)
   PORT=5001 DISABLE_SIMULATOR=true npm start
   ```

6. **Run automated tests:**
   ```bash
   # Unit + contract tests (Node built-in node:test)
   npm test

   # 50-client WS fan-out + 10-client reconnect replay load test
   npm run test:load

   # Run load test against a deployed Railway URL
   TARGET_URL=https://your-app.up.railway.app npm run test:load
   ```

---

## Build Milestones Note

The project was built incrementally across Phases 1–9 (keeping every module plain, readable JavaScript):
- **Phase 1:** Project setup, Express + MongoDB + `/api/health`, Vite React mobile-first shell.
- **Phase 2 (M1):** Auth & roles (`User`, admin seed, JWT middleware, `AuthModal`) — built right after Phase 1 and committed together with Phase 3.
- **Phase 3 (M2):** Match engine, looping 5-over ball simulator, exact scorecard, monotonic `seq`.
- **Phase 4 (M3):** Native `ws` hub, buffer-then-drain reconnect replay, `useMatchSocket`, live mobile UI.
- **Phase 5 (M4):** Over predictions with DB uniqueness & lock enforcement, auto-scoring, live leaderboard.
- **Phase 6 (M5):** Tiered Gemini/Groq `llmService`, sliding-window rate limiter, two-stage AI moderation, live fan chat.
- **Phase 7 (M6a, M6b, G2):** Async grounded AI commentary, deterministic stats engine, "Ask the Match", 3-highlight innings summaries.
- **Phase 8 (G1, Bonuses, M7):** Upstash Redis Pub/Sub multi-instance bus, Voice Ask + TTS, PWA + offline scorecard, wicket push notifications, accessibility polish, Hindi/Hinglish moderation, 30s Gemini cooldown, old-ball pruning.
- **Phase 9:** Nav/bell SVG icons, team country colors, automated unit/contract/50-client load tests, `README.md`, `ARCHITECTURE.md`.

---

## AI Usage Log

Gemini and Antigravity were used interactively to accelerate scaffolding, prompt refinement, and verification script authoring while enforcing strict simplicity constraints:
- No TypeScript, no Tailwind, no Socket.IO, no LangChain, and no Jest bloat — plain CommonJS, React, native `ws`, built-in `fetch`, and `node:test`.
- Every module was kept small, readable, and manually reviewed and verified end-to-end against MongoDB Atlas, Upstash Redis, Gemini/Groq APIs, and automated unit, contract, and 50-client WebSocket load tests.
