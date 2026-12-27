const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const {
  formatOvers,
  calculateRunRate,
  computeScoreboardFromBalls
} = require('../src/services/scorecard');
const {
  getBucketForRuns,
  calculatePredictionPoints
} = require('../src/services/predictionService');
const {
  checkChatRateLimit,
  resetRateLimits
} = require('../src/services/rateLimiter');
const { buildInningsStats } = require('../src/services/matchStatsService');
const { moderateMessage } = require('../src/services/moderationService');

describe('scorecard helpers', () => {
  it('formats base-6 cricket overs accurately', () => {
    assert.equal(formatOvers(0), '0.0');
    assert.equal(formatOvers(5), '0.5');
    assert.equal(formatOvers(6), '1.0');
    assert.equal(formatOvers(7), '1.1');
    assert.equal(formatOvers(30), '5.0');
  });

  it('calculates run rate safely including zero legal balls', () => {
    assert.equal(calculateRunRate(0, 0), 0);
    assert.equal(calculateRunRate(5, 0), 0);
    assert.equal(calculateRunRate(12, 6), 12);
    assert.equal(calculateRunRate(10, 4), 15);
  });

  it('computes exact scoreboard excluding wides and no-balls from legal balls', () => {
    const balls = [
      { runsBat: 4, runsExtra: 0, totalRuns: 4, isLegal: true, isWicket: false },
      { runsBat: 0, runsExtra: 1, totalRuns: 1, isLegal: false, isWicket: false }, // wide
      { runsBat: 2, runsExtra: 1, totalRuns: 3, isLegal: false, isWicket: false }, // no-ball + 2
      { runsBat: 0, runsExtra: 0, totalRuns: 0, isLegal: true, isWicket: true },
      { runsBat: 6, runsExtra: 0, totalRuns: 6, isLegal: true, isWicket: false }
    ];

    const sb = computeScoreboardFromBalls(balls, 5);
    assert.equal(sb.runs, 14);
    assert.equal(sb.wickets, 1);
    assert.equal(sb.legalBalls, 3);
    assert.equal(sb.overs, '0.3');
    assert.equal(sb.runRate, 28);
  });
});

describe('prediction bucket and scoring math', () => {
  it('maps runs into exact prediction buckets', () => {
    assert.equal(getBucketForRuns(0), '0-5');
    assert.equal(getBucketForRuns(5), '0-5');
    assert.equal(getBucketForRuns(6), '6-10');
    assert.equal(getBucketForRuns(10), '6-10');
    assert.equal(getBucketForRuns(11), '11+');
    assert.equal(getBucketForRuns(22), '11+');
  });

  it('awards 10 exact, 3 adjacent, and 0 opposite points', () => {
    assert.equal(calculatePredictionPoints('0-5', 4), 10);
    assert.equal(calculatePredictionPoints('6-10', 8), 10);
    assert.equal(calculatePredictionPoints('11+', 15), 10);

    assert.equal(calculatePredictionPoints('0-5', 7), 3);
    assert.equal(calculatePredictionPoints('6-10', 3), 3);
    assert.equal(calculatePredictionPoints('6-10', 14), 3);
    assert.equal(calculatePredictionPoints('11+', 9), 3);

    assert.equal(calculatePredictionPoints('0-5', 11), 0);
    assert.equal(calculatePredictionPoints('11+', 5), 0);
  });
});

describe('sliding-window chat rate limiter', () => {
  it('allows 5 messages in 10s and blocks the 6th with positive retryAfterMs', () => {
    resetRateLimits();
    const key = 'demo:test-user';

    for (let i = 0; i < 5; i += 1) {
      const check = checkChatRateLimit(key, 5, 10000);
      assert.equal(check.allowed, true);
      assert.equal(check.remaining, 5 - (i + 1));
    }

    const blocked = checkChatRateLimit(key, 5, 10000);
    assert.equal(blocked.allowed, false);
    assert.ok(blocked.retryAfterMs > 0);
  });
});

describe('matchStatsService deterministic calculations', () => {
  it('excludes wides from balls faced, includes no-balls, and computes economy', () => {
    const balls = [
      {
        innings: 1,
        over: 1,
        battingTeam: 'India',
        bowlingTeam: 'Australia',
        batter: 'Rohit Sharma',
        bowler: 'Mitchell Starc',
        runsBat: 0,
        extraType: 'wide',
        runsExtra: 1,
        totalRuns: 1,
        isLegal: false,
        isWicket: false
      },
      {
        innings: 1,
        over: 1,
        battingTeam: 'India',
        bowlingTeam: 'Australia',
        batter: 'Rohit Sharma',
        bowler: 'Mitchell Starc',
        runsBat: 4,
        extraType: 'noball',
        runsExtra: 1,
        totalRuns: 5,
        isLegal: false,
        isWicket: false
      },
      {
        innings: 1,
        over: 1,
        battingTeam: 'India',
        bowlingTeam: 'Australia',
        batter: 'Rohit Sharma',
        bowler: 'Mitchell Starc',
        runsBat: 6,
        extraType: 'none',
        runsExtra: 0,
        totalRuns: 6,
        isLegal: true,
        isWicket: false
      },
      {
        innings: 1,
        over: 1,
        battingTeam: 'India',
        bowlingTeam: 'Australia',
        batter: 'Yashasvi Jaiswal',
        bowler: 'Mitchell Starc',
        runsBat: 0,
        extraType: 'none',
        runsExtra: 0,
        totalRuns: 0,
        isLegal: true,
        isWicket: true,
        wicketType: 'bowled',
        dismissedBatter: 'Yashasvi Jaiswal'
      }
    ];

    const stats = buildInningsStats(balls, {
      innings: 1,
      battingTeam: 'India',
      bowlingTeam: 'Australia'
    });

    const rohit = stats.batters.find((b) => b.name === 'Rohit Sharma');
    assert.equal(rohit.runs, 10);
    assert.equal(rohit.ballsFaced, 2); // no-ball counted, wide excluded
    assert.equal(rohit.fours, 1);
    assert.equal(rohit.sixes, 1);
    assert.deepEqual(stats.topScorer.names, ['Rohit Sharma']);

    const starc = stats.bowlers.find((bw) => bw.name === 'Mitchell Starc');
    assert.equal(starc.legalBalls, 2);
    assert.equal(starc.runsConceded, 12);
    assert.equal(starc.wickets, 1);
    assert.equal(starc.economy, 36);
  });
});

describe('moderationService local guardrail', () => {
  it('blocks English and Hinglish abuse immediately without LLM call', async () => {
    const en = await moderateMessage('You stupid idiot shut up!');
    assert.equal(en.allowed, false);
    assert.equal(en.source, 'local');

    const hi = await moderateMessage('Tu ekdum chutiya hai bakwas band kar!');
    assert.equal(hi.allowed, false);
    assert.equal(hi.source, 'local');
  });
});
