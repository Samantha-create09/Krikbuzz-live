# Krikbuzz Live — Architecture

This document summarizes how Krikbuzz Live delivers low-latency cricket updates, gapless reconnect replay, hallucination-free AI features, and multi-instance horizontal scaling.

---

## 1. System Architecture

```mermaid
flowchart LR
    Client["Mobile-First React PWA\n(Vite + Service Worker + localStorage Cache)"]
    ExpressA["Server Instance A\nExpress + Native ws Hub\n+ Ball Simulator"]
    ExpressB["Server Instance B\nExpress + Native ws Hub\n(DISABLE_SIMULATOR=true)"]
    Redis["Upstash Redis Pub/Sub\nchannel: krikbuzz:realtime"]
    Mongo["MongoDB Atlas\n(Matches, Balls, Users,\nPredictions, Chat, Summaries)"]
    LLM["Tiered LLM Router\nPrimary: Gemini 3.5 Flash-Lite / 3.8 Flash\nFallback: Groq openai/gpt-oss-20b"]

    Client <-->|"HTTPS /api + WSS /ws"| ExpressA
    Client <-->|"HTTPS /api + WSS /ws"| ExpressB
    ExpressA <-->|"Publish / Subscribe"| Redis
    ExpressB <-->|"Publish / Subscribe"| Redis
    ExpressA <--> Mongo
    ExpressB <--> Mongo
    ExpressA -->|"REST via fetch()"| LLM
```

- **Single-URL Production Deployment:** Express serves both `/api/*`, `/ws`, and the compiled Vite frontend (`client/dist`), eliminating CORS mismatches on Railway. `/sw.js` is served with `Cache-Control: no-cache` so PWA updates roll out promptly.
- **Dual-Connection Redis Bus (`server/src/services/realtimeBus.js`):** Redis forbids regular commands (`PUBLISH`) on a socket in `SUBSCRIBE` mode, so each instance holds a dedicated `pubClient` and `subClient`. When `REDIS_URL` is unset or unavailable, the bus falls back cleanly to an in-memory `EventEmitter`.
- **Event Bridge:** Domain services emit local `matchEvents` (`ball`, `leaderboardUpdate`, `chat`, `commentaryUpdate`, `inningsSummary`). `realtimeBus` bridges those onto Redis so **every** instance's WebSocket hub fans them out to its connected clients in under 1 second.

---

## 2. Data Model & Indexes

| Collection | Key Fields | Indexes | Why It Exists |
| --- | --- | --- | --- |
| `users` | `name`, `email`, `passwordHash`, `role` (`fan` \| `admin`) | `email` (unique) | Server-side auth; `toPublicJSON()` strips `passwordHash` |
| `matches` | `matchId`, `matchRound`, `lastSeq`, `currentInnings`, `runs`, `wickets`, `legalBalls`, `target`, `striker`, `nonStriker`, `bowler`, `status` | `matchId` (unique) | Current live scoreboard & atomic `lastSeq` counter |
| `balls` | `matchId`, `matchRound`, `seq`, `innings`, `over`, `overLabel`, `runsBat`, `extraType`, `runsExtra`, `totalRuns`, `isLegal`, `isWicket`, `commentary`, `commentarySource`, `scoreboard` | `{ matchId: 1, seq: 1 }` (unique), `matchRound` | Immutable ball ledger, exact scorecard snapshots, and `?since=<seq>` replay |
| `predictions` | `matchId`, `matchRound`, `userId`, `userName`, `innings`, `over`, `bucket`, `status`, `actualRuns`, `actualBucket`, `points` | `{ matchId: 1, matchRound: 1, userId: 1, innings: 1, over: 1 }` (unique) | Enforces **one prediction per fan per over** at the DB level even under concurrent double-clicks |
| `chatmessages` | `matchId`, `userId`, `userName`, `userRole`, `text`, `createdAt` | `{ matchId: 1, createdAt: -1 }` | Fast chronological retrieval of latest 50 moderated messages |
| `inningssummaries` | `matchId`, `matchRound`, `innings`, `scoreLine`, `summary`, `highlights[3]`, `source` | `{ matchId: 1, matchRound: 1, innings: 1 }` (unique) | Persists exactly one 3-highlight summary per completed innings |

### Why `seq` Never Resets Across Loops

The `demo` match loops continuously after 2 innings of 5 overs:
- `matchRound` increments (`1 → 2 → 3...`) and runs/wickets/overs reset to `0`.
- `lastSeq` **only** increases via MongoDB atomic `$inc` (`1, 2, 3, ...`) and is excluded from later `$set` updates.
- Result: reconnecting clients using `?since=<lastSeq>` never break across a round reset, and `{ matchId, seq }` remains strictly unique forever. Every 200 balls (`seq > 5000`), balls older than `seq - 5000` are pruned asynchronously to stay within Atlas free-tier storage.

---

## 3. How a Reconnecting Fan Gets Missed Balls (Buffer-Then-Drain)

```mermaid
sequenceDiagram
    participant Fan as Fan Client (lastSeq = 100)
    participant WS as ws/hub.js
    participant DB as MongoDB (balls)
    participant Bus as Redis / matchEvents

    Fan->>WS: Connect /ws?matchId=demo&since=100
    WS->>WS: Register client (isReplaying=true, pendingQueue=[], lastSentSeq=100)
    WS-->>Fan: { type: "connected", matchId: "demo" }
    WS->>DB: Ball.find({ matchId: "demo", seq: { $gt: 100 } }).sort({ seq: 1 })
    Bus-->>WS: Live ball seq=104 arrives mid-query
    WS->>WS: Buffer seq=104 in client.pendingQueue (do NOT send yet)
    DB-->>WS: Returns balls seq=101, 102, 103, 104
    WS-->>Fan: Send 101, 102, 103, 104 (replay: true), lastSentSeq=104
    WS->>WS: Drain pendingQueue: skip 104 (seq <= lastSentSeq)
    WS->>WS: Set isReplaying=false
    Bus-->>WS: Live ball seq=105 arrives
    WS-->>Fan: Send 105 (replay: false), lastSentSeq=105
```

1. **Zero gaps:** Registering in the room *before* querying MongoDB ensures no live delivery slips between the DB snapshot and live streaming.
2. **Zero duplicates:** Both the server (`item.seq > client.lastSentSeq`) and client (`useMatchSocket` `lastSeqRef` + `mergeBallsBySeq`) deduplicate strictly by `seq`.
3. **Fast fan-out:** Each live event is `JSON.stringify`'d **once** and written directly to every open socket in the match room.

---

## 4. How We Stop AI From Inventing Stats

```text
Stored Balls (MongoDB)
        │
        ▼
matchStatsService.js (pure JS arithmetic)
  • Excludes wides from batter balls faced; includes no-balls
  • Computes exact run rate, economy, wickets (excl. run-outs), ties, highest over
  • Appends explicit unavailableDataNote (toss, venue, weather, speeds, career stats)
        │
        ▼
llmService.js (tier: "strong", temperature: 0.1)
  • Strict prompt: ONLY cite VERIFIED_MATCH_STATS JSON
  • Hard refusal rule for missing/future facts
        │
        ▼
Grounded Answer (or deterministic JS fallback if all LLMs fail)
```

- **AI Ball Commentary (`M6a`):** Runs asynchronously after the deterministic ball broadcast so LLM latency never delays live scores. Skips LLM calls completely when `getRoomClientCount(matchId) === 0` and enforces a `2.5s` per-match cooldown.
- **Chat Moderation (`M5`):** Sliding-window rate limit (`5 msg / 10s`) runs **before** AI moderation so spammers cannot exhaust LLM quota. Stage 1 regex catches blatant English + Hinglish abuse in `<1ms`; Stage 2 LLM catches nuanced harassment and fails open if providers are unreachable.
- **Provider Resilience:** Any Gemini `429`/`503` puts that model on a 30-second cooldown and routes traffic straight to Groq (`openai/gpt-oss-20b` with `reasoning_effort: 'low'` and JSON token headroom).

---

## 5. Key Trade-Offs

| Decision | Chosen | Alternative | Trade-Off |
| --- | --- | --- | --- |
| Real-time transport | Native `ws` | Socket.IO | Tiny bundle, zero protocol overhead, explicit buffer-then-drain replay; we wrote ~100 lines of room/heartbeat code ourselves |
| Database | MongoDB Atlas + unique indexes | PostgreSQL | Flexible ball snapshots & fast Atlas setup; compound unique indexes guarantee no duplicate `seq` or double predictions |
| Hosting | Single-URL Railway | Split Vercel + Render | Zero CORS issues, WebSockets work natively over same origin, single deploy pipeline |
| Rate limiter | In-memory sliding window | Redis sorted set | Zero extra network hop and simple interview-ready logic; trade-off is per-instance state (must move to Redis at multi-pod scale) |
| AI commentary | Async post-broadcast + 0-viewer skip | Inline blocking before WS send | Sub-100ms live ball delivery & zero wasted quota on idle matches; commentary upgrades smoothly `fallback → ai` a moment later |

---

## 6. What Breaks First at 100,000 Concurrent Fans

Listed in the order they would hit limits on the current setup, with the exact production fix for each:

1. **Single Node process / OS socket & event-loop limits (~10k–30k WS per instance):**
   - *Fix:* Run multiple stateless WS pods behind an L4 load balancer (sticky/direct TCP upgrade) wired to Redis Pub/Sub (or Redis Cluster / NATS for fan-out sharding per `matchId`).
2. **MongoDB Atlas M0 connection & read surge during a mass reconnect storm (100k fans reconnecting after a wicket or network blip):**
   - *Fix:* Cache the last 60–100 balls per match in a **Redis ring buffer / stream** so `?since=<seq>` replays are served from memory in `<2ms` without hammering MongoDB; keep jittered client reconnect backoff to flatten spikes.
3. **In-memory chat rate limiter is not shared across instances:**
   - *Fix:* Move `checkChatRateLimit` to an atomic Redis Lua script / sliding-window sorted set (`ZREMRANGEBYSCORE` + `ZCARD` + `ZADD`) so 5 msg / 10s holds globally across all pods.
4. **External LLM API rate limits & latency under heavy chat/Q&A bursts:**
   - *Fix:* Cache popular "Ask the Match" answers per `(matchId, lastSeq, normalizedQuestion)` in Redis for 5–10 seconds, route moderation & commentary through a bounded async worker queue, and keep Stage 1 local guardrails + deterministic fallbacks active.
5. **Single in-memory simulator mutex (`matchLocks`):**
   - *Fix:* Run one dedicated match-producer worker (or leader-elected service) separate from WebSocket fan-out pods so horizontal scaling never duplicates ball generation.
