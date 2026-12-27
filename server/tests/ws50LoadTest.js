const http = require('node:http');
const path = require('node:path');
const assert = require('node:assert/strict');

require('dotenv').config({ path: path.resolve(__dirname, '../.env') });

const WebSocket = require('ws');
const mongoose = require('mongoose');
const connectDB = require('../src/config/db');
const seedAdmin = require('../src/services/seedAdmin');
const { ensureDemoMatch } = require('../src/services/ballSimulator');
const { initRealtimeBus, closeRealtimeBus } = require('../src/services/realtimeBus');
const { attachWebSocketHub } = require('../src/ws/hub');
const app = require('../src/app');
const Ball = require('../src/models/Ball');

const TOTAL_CLIENTS = 50;
const RECONNECT_CLIENTS = 10;
const MISSED_BALLS = 3;

function toWsBase(httpBase) {
  return httpBase.replace(/^http/i, 'ws');
}

function openWsClient(wsUrl) {
  const ws = new WebSocket(wsUrl);
  const events = [];
  let connected = false;

  const ready = new Promise((resolve, reject) => {
    ws.on('error', reject);
    ws.on('message', (raw) => {
      const msg = JSON.parse(raw.toString());
      events.push({ at: Date.now(), msg });
      if (msg.type === 'connected' && !connected) {
        connected = true;
        resolve();
      }
    });
  });

  const close = () =>
    new Promise((resolve) => {
      if (ws.readyState === WebSocket.CLOSED) {
        resolve();
        return;
      }
      ws.once('close', resolve);
      ws.close();
    });

  return { ws, events, ready, close };
}

function waitFor(fn, timeoutMs = 8000, label = 'condition') {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const iv = setInterval(() => {
      if (fn()) {
        clearInterval(iv);
        resolve();
      } else if (Date.now() - start > timeoutMs) {
        clearInterval(iv);
        reject(new Error(`Timed out waiting for ${label}`));
      }
    }, 15);
  });
}

function percentile95(sortedNumbers) {
  if (sortedNumbers.length === 0) return 0;
  const idx = Math.min(
    sortedNumbers.length - 1,
    Math.ceil(sortedNumbers.length * 0.95) - 1
  );
  return sortedNumbers[idx];
}

async function loginAsAdmin(httpBase) {
  const email = process.env.ADMIN_EMAIL || 'admin@krikbuzz.live';
  const password = process.env.ADMIN_PASSWORD || 'AdminPassword123!';
  const res = await fetch(`${httpBase}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password })
  });
  if (!res.ok) {
    throw new Error(`Admin login failed with HTTP ${res.status}`);
  }
  const body = await res.json();
  return body.token;
}

async function triggerSimulate(httpBase, adminToken) {
  const res = await fetch(`${httpBase}/api/matches/demo/simulate`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminToken}` }
  });
  if (!res.ok) {
    throw new Error(`Simulate failed with HTTP ${res.status}`);
  }
  const body = await res.json();
  return body.ball.seq;
}

(async () => {
  const externalTarget = process.env.TARGET_URL
    ? process.env.TARGET_URL.replace(/\/$/, '')
    : null;

  let localServer = null;
  let localWss = null;
  let httpBase = externalTarget;
  const createdSeqs = [];
  const activeClients = [];

  try {
    if (!externalTarget) {
      process.env.DISABLE_SIMULATOR = 'true';
      delete process.env.REDIS_URL;

      await connectDB();
      await seedAdmin();
      await ensureDemoMatch();
      await initRealtimeBus();

      localServer = http.createServer(app);
      localWss = attachWebSocketHub(localServer);
      await new Promise((resolve) => localServer.listen(0, '127.0.0.1', resolve));
      httpBase = `http://127.0.0.1:${localServer.address().port}`;
    }

    const wsUrl = `${toWsBase(httpBase)}/ws?matchId=demo`;
    console.log(
      `Running 50-client WS load test against ${httpBase} (${externalTarget ? 'remote' : 'local'})`
    );

    const adminToken = await loginAsAdmin(httpBase);

    // 1. Connect 50 concurrent native ws clients
    const clients = Array.from({ length: TOTAL_CLIENTS }, () =>
      openWsClient(wsUrl)
    );
    activeClients.push(...clients);
    await Promise.all(clients.map((c) => c.ready));

    // 2. Trigger one live ball and measure fan-out latency across all 50 clients
    const t0 = Date.now();
    const liveSeq = await triggerSimulate(httpBase, adminToken);
    if (!externalTarget) createdSeqs.push(liveSeq);

    await waitFor(
      () =>
        clients.every((c) =>
          c.events.some((e) => e.msg.type === 'ball' && e.msg.seq === liveSeq)
        ),
      10000,
      'all 50 clients receiving live ball'
    );

    const latencies = clients
      .map((c) => {
        const hit = c.events.find(
          (e) => e.msg.type === 'ball' && e.msg.seq === liveSeq
        );
        return hit.at - t0;
      })
      .sort((a, b) => a - b);

    const firstAt = clients.reduce((min, c) => {
      const hit = c.events.find(
        (e) => e.msg.type === 'ball' && e.msg.seq === liveSeq
      );
      return Math.min(min, hit.at);
    }, Infinity);

    const spreadLatencies = clients
      .map((c) => {
        const hit = c.events.find(
          (e) => e.msg.type === 'ball' && e.msg.seq === liveSeq
        );
        return hit.at - firstAt;
      })
      .sort((a, b) => a - b);

    const maxLatencyMs = latencies[latencies.length - 1];
    const p95LatencyMs = percentile95(latencies);
    const maxSpreadMs = spreadLatencies[spreadLatencies.length - 1];

    // 3. Disconnect 10 clients, simulate 3 balls while offline, reconnect with ?since=liveSeq
    const dropped = clients.slice(0, RECONNECT_CLIENTS);
    await Promise.all(dropped.map((c) => c.close()));

    const missedSeqs = [];
    for (let i = 0; i < MISSED_BALLS; i += 1) {
      const seq = await triggerSimulate(httpBase, adminToken);
      missedSeqs.push(seq);
      if (!externalTarget) createdSeqs.push(seq);
    }

    const reconnected = Array.from({ length: RECONNECT_CLIENTS }, () =>
      openWsClient(`${wsUrl}&since=${liveSeq}`)
    );
    activeClients.push(...reconnected);
    await Promise.all(reconnected.map((c) => c.ready));

    await waitFor(
      () =>
        reconnected.every((c) => {
          const got = c.events
            .filter((e) => e.msg.type === 'ball' && e.msg.seq > liveSeq)
            .map((e) => e.msg.seq);
          return got.length >= MISSED_BALLS;
        }),
      10000,
      'all 10 reconnected clients catching up'
    );

    let replayVerified = 0;
    for (const client of reconnected) {
      const seqs = client.events
        .filter((e) => e.msg.type === 'ball' && e.msg.seq > liveSeq)
        .map((e) => e.msg.seq);
      const unique = new Set(seqs);
      const strictAsc = seqs.every((s, idx) => idx === 0 || s > seqs[idx - 1]);
      const hasAllMissed = missedSeqs.every((s) => unique.has(s));
      if (unique.size === seqs.length && strictAsc && hasAllMissed) {
        replayVerified += 1;
      }
    }

    assert.equal(replayVerified, RECONNECT_CLIENTS);

    console.log(
      JSON.stringify(
        {
          result: 'PASS',
          clientsReceived: `${TOTAL_CLIENTS}/${TOTAL_CLIENTS}`,
          liveSeq,
          maxLatencyMs,
          p95LatencyMs,
          fanoutSpreadMs: maxSpreadMs,
          missedSeqs,
          replayVerified: `${replayVerified}/${RECONNECT_CLIENTS}`
        },
        null,
        2
      )
    );
  } catch (err) {
    console.error('LOAD TEST FAILED:', err.message);
    process.exitCode = 1;
  } finally {
    await Promise.all(activeClients.map((c) => c.close()));

    if (!externalTarget && createdSeqs.length > 0) {
      await Ball.deleteMany({ matchId: 'demo', seq: { $in: createdSeqs } });
    }
    if (localWss) {
      await new Promise((resolve) => localWss.close(resolve));
    }
    if (localServer) {
      await new Promise((resolve) => localServer.close(resolve));
    }
    if (!externalTarget) {
      await closeRealtimeBus();
      await mongoose.disconnect();
    }
  }
})();
