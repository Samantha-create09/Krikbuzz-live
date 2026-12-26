const Ball = require('../models/Ball');
const Prediction = require('../models/Prediction');
const matchEvents = require('./matchEvents');

const BUCKETS = ['0-5', '6-10', '11+'];

let overCompleteListener = null;
let inningsCompleteListener = null;

function getBucketForRuns(runs) {
  const safeRuns = Number(runs) || 0;
  if (safeRuns <= 5) {
    return '0-5';
  }
  if (safeRuns <= 10) {
    return '6-10';
  }
  return '11+';
}

// Bucket distance scoring: exact match = 10 pts, adjacent bucket = 3 pts, opposite = 0 pts.
function calculatePredictionPoints(predictedBucket, actualRuns) {
  const actualBucket = getBucketForRuns(actualRuns);
  const predictedIndex = BUCKETS.indexOf(predictedBucket);
  const actualIndex = BUCKETS.indexOf(actualBucket);

  if (predictedIndex === -1 || actualIndex === -1) {
    return 0;
  }

  const distance = Math.abs(predictedIndex - actualIndex);
  if (distance === 0) {
    return 10;
  }
  if (distance === 1) {
    return 3;
  }
  return 0;
}

// Locks an over as soon as it ends, the match finishes, or even one delivery (incl. wide/noball) is bowled.
async function isOverLocked(match, innings, over) {
  if (match.status === 'completed') {
    return {
      locked: true,
      reason: 'Match round just completed; wait for next round'
    };
  }

  if (innings < match.currentInnings) {
    return { locked: true, reason: 'Innings already completed' };
  }

  if (innings === match.currentInnings) {
    const currentOver =
      typeof match.currentOver === 'number'
        ? match.currentOver
        : Math.floor((match.legalBalls || 0) / 6) + 1;

    if (over < currentOver) {
      return {
        locked: true,
        reason: 'Over has already started; predictions are locked'
      };
    }

    const firstBallExists = await Ball.exists({
      matchId: match.matchId,
      matchRound: match.matchRound,
      innings,
      over
    });

    if (firstBallExists) {
      return {
        locked: true,
        reason: 'Over has already started; predictions are locked'
      };
    }
  }

  return { locked: false };
}

async function getMatchLeaderboard(matchId) {
  const rows = await Prediction.aggregate([
    { $match: { matchId } },
    { $sort: { updatedAt: 1, createdAt: 1 } },
    {
      $group: {
        _id: '$userId',
        name: { $last: '$userName' },
        points: { $sum: '$points' },
        totalPredictions: { $sum: 1 },
        scoredPredictions: {
          $sum: { $cond: [{ $eq: ['$status', 'scored'] }, 1, 0] }
        },
        exactHits: {
          $sum: { $cond: [{ $eq: ['$points', 10] }, 1, 0] }
        },
        adjacentHits: {
          $sum: { $cond: [{ $eq: ['$points', 3] }, 1, 0] }
        }
      }
    },
    { $sort: { points: -1, exactHits: -1, name: 1 } }
  ]);

  return rows.map((row) => ({
    userId: row._id.toString(),
    name: row.name,
    points: row.points,
    totalPredictions: row.totalPredictions,
    scoredPredictions: row.scoredPredictions,
    exactHits: row.exactHits,
    adjacentHits: row.adjacentHits
  }));
}

async function scorePredictionsForOver({ matchId, matchRound, innings, over }) {
  if (!matchId || !matchRound || !innings || !over) {
    return null;
  }

  const pending = await Prediction.find({
    matchId,
    matchRound,
    innings,
    over,
    status: 'pending'
  })
    .select('_id bucket')
    .lean();

  if (pending.length === 0) {
    return null;
  }

  const balls = await Ball.find({
    matchId,
    matchRound,
    innings,
    over
  })
    .select('totalRuns runsBat runsExtra')
    .lean();

  const actualRuns = balls.reduce((sum, ball) => {
    const total =
      typeof ball.totalRuns === 'number'
        ? ball.totalRuns
        : (Number(ball.runsBat) || 0) + (Number(ball.runsExtra) || 0);
    return sum + total;
  }, 0);

  const actualBucket = getBucketForRuns(actualRuns);
  let updatedCount = 0;

  // Guard each update with status: 'pending' so back-to-back overComplete + inningsComplete
  // events on ball 6 never score or broadcast the same over twice.
  for (const pred of pending) {
    const points = calculatePredictionPoints(pred.bucket, actualRuns);
    const updated = await Prediction.findOneAndUpdate(
      { _id: pred._id, status: 'pending' },
      {
        $set: {
          actualRuns,
          actualBucket,
          points,
          status: 'scored'
        }
      },
      { new: true }
    );
    if (updated) {
      updatedCount += 1;
    }
  }

  if (updatedCount === 0) {
    return null;
  }

  const leaderboard = await getMatchLeaderboard(matchId);

  // Push fresh standings immediately over WebSocket so fans see points jump live.
  matchEvents.emit('leaderboardUpdate', {
    matchId,
    innings,
    over,
    actualRuns,
    actualBucket,
    leaderboard
  });

  return { actualRuns, actualBucket, updatedCount, leaderboard };
}

function initPredictionScoringListener() {
  if (overCompleteListener) {
    matchEvents.off('overComplete', overCompleteListener);
  }
  if (inningsCompleteListener) {
    matchEvents.off('inningsComplete', inningsCompleteListener);
  }

  const handleScoreEvent = async (payload) => {
    try {
      await scorePredictionsForOver({
        matchId: payload.matchId,
        matchRound: payload.matchRound,
        innings: payload.innings,
        over: payload.over
      });
    } catch (err) {
      console.error('Prediction scoring error:', err.message);
    }
  };

  overCompleteListener = handleScoreEvent;
  inningsCompleteListener = handleScoreEvent;

  matchEvents.on('overComplete', overCompleteListener);
  matchEvents.on('inningsComplete', inningsCompleteListener);
}

module.exports = {
  BUCKETS,
  getBucketForRuns,
  calculatePredictionPoints,
  isOverLocked,
  scorePredictionsForOver,
  getMatchLeaderboard,
  initPredictionScoringListener
};
