const http = require('node:http');
const path = require('node:path');
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');

require('dotenv').config({ path: path.resolve(__dirname, '../.env') });

const mongoose = require('mongoose');
const connectDB = require('../src/config/db');
const seedAdmin = require('../src/services/seedAdmin');
const { ensureDemoMatch } = require('../src/services/ballSimulator');
const { initRealtimeBus, closeRealtimeBus } = require('../src/services/realtimeBus');
const { resetRateLimits } = require('../src/services/rateLimiter');
const { attachWebSocketHub } = require('../src/ws/hub');
const app = require('../src/app');
const Match = require('../src/models/Match');
const Ball = require('../src/models/Ball');
const Prediction = require('../src/models/Prediction');
const ChatMessage = require('../src/models/ChatMessage');
const User = require('../src/models/User');

const TEST_MATCH_ID = '__contract_test__';
const RUN_ID = Date.now();
const FAN_EMAIL = `contract_fan_${RUN_ID}@example.com`;
const ADMIN_EMAIL = process.env.ADMIN_EMAIL || 'admin@krikbuzz.live';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'AdminPassword123!';

let server = null;
let wss = null;
let baseUrl = '';
let fanToken = '';
let adminToken = '';
let prevRedisUrl = '';

async function reqJson(route, options = {}) {
  const response = await fetch(`${baseUrl}${route}`, options);
  const body = await response.json();
  return { status: response.status, body };
}

describe('Krikbuzz Live API contracts', () => {
  before(async () => {
    process.env.DISABLE_SIMULATOR = 'true';
    prevRedisUrl = process.env.REDIS_URL || '';
    // Keep contract test isolated on the local bus so it never collides with running dev instances.
    delete process.env.REDIS_URL;

    await connectDB();
    await seedAdmin();
    await ensureDemoMatch();
    await initRealtimeBus();
    resetRateLimits();

    await Match.deleteOne({ matchId: TEST_MATCH_ID });
    await Ball.deleteMany({ matchId: TEST_MATCH_ID });
    await Prediction.deleteMany({ matchId: TEST_MATCH_ID });
    await ChatMessage.deleteMany({ matchId: TEST_MATCH_ID });

    await Match.create({
      matchId: TEST_MATCH_ID,
      title: 'IND vs AUS · Contract Test',
      oversPerInnings: 5,
      battingTeam: 'India',
      bowlingTeam: 'Australia',
      striker: 'Rohit Sharma',
      nonStriker: 'Yashasvi Jaiswal',
      bowler: 'Mitchell Starc'
    });

    server = http.createServer(app);
    wss = attachWebSocketHub(server);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    await Match.deleteOne({ matchId: TEST_MATCH_ID });
    await Ball.deleteMany({ matchId: TEST_MATCH_ID });
    await Prediction.deleteMany({ matchId: TEST_MATCH_ID });
    await ChatMessage.deleteMany({ matchId: TEST_MATCH_ID });
    await User.deleteOne({ email: FAN_EMAIL });

    if (prevRedisUrl) {
      process.env.REDIS_URL = prevRedisUrl;
    }

    if (wss) {
      await new Promise((resolve) => wss.close(resolve));
    }
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    await closeRealtimeBus();
    await mongoose.disconnect();
  });

  it('GET /api/health returns exact { status: "ok" }', async () => {
    const { status, body } = await reqJson('/api/health');
    assert.equal(status, 200);
    assert.deepEqual(body, { status: 'ok' });
  });

  it('POST /api/auth/signup forces role=fan and rejects duplicate email', async () => {
    const first = await reqJson('/api/auth/signup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Contract Fan',
        email: FAN_EMAIL,
        password: 'password123',
        role: 'admin'
      })
    });
    assert.equal(first.status, 201);
    assert.ok(first.body.token);
    assert.equal(first.body.user.role, 'fan');
    assert.equal('passwordHash' in first.body.user, false);

    const dup = await reqJson('/api/auth/signup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Contract Fan',
        email: FAN_EMAIL,
        password: 'password123'
      })
    });
    assert.equal(dup.status, 409);
  });

  it('POST /api/auth/login authenticates fan and admin', async () => {
    const fanLogin = await reqJson('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: FAN_EMAIL, password: 'password123' })
    });
    assert.equal(fanLogin.status, 200);
    assert.equal(fanLogin.body.user.role, 'fan');
    fanToken = fanLogin.body.token;

    const admLogin = await reqJson('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD })
    });
    assert.equal(admLogin.status, 200);
    assert.equal(admLogin.body.user.role, 'admin');
    adminToken = admLogin.body.token;
  });

  it('GET /api/matches returns demo match with scoreboard', async () => {
    const { status, body } = await reqJson('/api/matches');
    assert.equal(status, 200);
    assert.ok(Array.isArray(body.matches));
    assert.ok(body.matches.some((m) => m.matchId === 'demo' && m.scoreboard));
  });

  it('POST /api/matches/:id/simulate enforces 401/403/201 and balls ?since filters strictly', async () => {
    const noAuth = await reqJson(`/api/matches/${TEST_MATCH_ID}/simulate`, {
      method: 'POST'
    });
    assert.equal(noAuth.status, 401);

    const asFan = await reqJson(`/api/matches/${TEST_MATCH_ID}/simulate`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${fanToken}` }
    });
    assert.equal(asFan.status, 403);

    const b1 = await reqJson(`/api/matches/${TEST_MATCH_ID}/simulate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`
      },
      body: JSON.stringify({ runsBat: 4 })
    });
    assert.equal(b1.status, 201);

    const b2 = await reqJson(`/api/matches/${TEST_MATCH_ID}/simulate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`
      },
      body: JSON.stringify({ runsBat: 6 })
    });
    assert.equal(b2.status, 201);

    const sinceRes = await reqJson(
      `/api/matches/${TEST_MATCH_ID}/balls?since=${b1.body.ball.seq}`
    );
    assert.equal(sinceRes.status, 200);
    assert.deepEqual(
      sinceRes.body.balls.map((b) => b.seq),
      [b2.body.ball.seq]
    );
  });

  it('predictions enforce over-lock, duplicate 409, and expose leaderboard', async () => {
    const locked = await reqJson(`/api/matches/${TEST_MATCH_ID}/predictions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${fanToken}`
      },
      body: JSON.stringify({ innings: 1, over: 1, bucket: '6-10' })
    });
    assert.equal(locked.status, 409);

    const ok = await reqJson(`/api/matches/${TEST_MATCH_ID}/predictions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${fanToken}`
      },
      body: JSON.stringify({ innings: 1, over: 2, bucket: '6-10' })
    });
    assert.equal(ok.status, 201);

    const dup = await reqJson(`/api/matches/${TEST_MATCH_ID}/predictions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${fanToken}`
      },
      body: JSON.stringify({ innings: 1, over: 2, bucket: '11+' })
    });
    assert.equal(dup.status, 409);

    const lb = await reqJson(`/api/matches/${TEST_MATCH_ID}/leaderboard`);
    assert.equal(lb.status, 200);
    assert.ok(Array.isArray(lb.body.leaderboard));
  });

  it('chat enforces 201 clean, 422 abuse block, and 429 on 6th rapid message', async () => {
    resetRateLimits();
    const postChat = (text) =>
      reqJson(`/api/matches/${TEST_MATCH_ID}/chat`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${fanToken}`
        },
        body: JSON.stringify({ text })
      });

    const m1 = await postChat('What a fantastic shot!');
    assert.equal(m1.status, 201);

    const m2 = await postChat('You stupid idiot shut up!');
    assert.equal(m2.status, 422);

    const m3 = await postChat('Great timing!');
    const m4 = await postChat('Super boundary!');
    const m5 = await postChat('Come on India!');
    assert.equal(m3.status, 201);
    assert.equal(m4.status, 201);
    assert.equal(m5.status, 201);

    const m6 = await postChat('Sixth rapid message within ten seconds');
    assert.equal(m6.status, 429);
  });

  it('POST /api/matches/:id/ask returns grounded answer and refuses unrecorded facts', async () => {
    const topRes = await reqJson(`/api/matches/${TEST_MATCH_ID}/ask`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question: 'Who is the top scorer?' })
    });
    assert.equal(topRes.status, 200);
    assert.equal(typeof topRes.body.answer, 'string');
    assert.match(topRes.body.answer, /Rohit\s+Sharma/i);
    assert.match(topRes.body.answer, /\b10\b/);

    const refRes = await reqJson(`/api/matches/${TEST_MATCH_ID}/ask`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        question: 'Who won the toss and what is the stadium weather?'
      })
    });
    assert.equal(refRes.status, 200);
    assert.match(refRes.body.answer, /can't answer|only have live|not available/i);
  });
});
