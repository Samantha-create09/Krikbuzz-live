const Match = require('../models/Match');
const Prediction = require('../models/Prediction');
const {
  BUCKETS,
  isOverLocked,
  getMatchLeaderboard
} = require('../services/predictionService');

async function createPrediction(req, res) {
  try {
    const { id } = req.params;
    const { innings, over, bucket } = req.body || {};

    const match = await Match.findOne({ matchId: id }).lean();
    if (!match) {
      return res.status(404).json({ error: 'Match not found' });
    }

    const parsedInnings = Number(innings);
    if (!Number.isInteger(parsedInnings) || (parsedInnings !== 1 && parsedInnings !== 2)) {
      return res.status(400).json({ error: 'Innings must be 1 or 2' });
    }

    const maxOvers = match.oversPerInnings || 5;
    const parsedOver = Number(over);
    if (
      !Number.isInteger(parsedOver) ||
      parsedOver < 1 ||
      parsedOver > maxOvers
    ) {
      return res
        .status(400)
        .json({ error: `Over must be an integer between 1 and ${maxOvers}` });
    }

    if (typeof bucket !== 'string' || !BUCKETS.includes(bucket)) {
      return res
        .status(400)
        .json({ error: 'Bucket must be one of: 0-5, 6-10, 11+' });
    }

    const lockCheck = await isOverLocked(match, parsedInnings, parsedOver);
    if (lockCheck.locked) {
      return res.status(409).json({ error: lockCheck.reason });
    }

    const prediction = await Prediction.create({
      matchId: id,
      matchRound: match.matchRound,
      userId: req.user._id,
      userName: req.user.name,
      innings: parsedInnings,
      over: parsedOver,
      bucket
    });

    return res.status(201).json({ prediction });
  } catch (err) {
    if (err && err.code === 11000) {
      return res
        .status(409)
        .json({ error: 'You have already predicted this over' });
    }
    console.error('createPrediction error:', err.message);
    return res.status(500).json({ error: 'Unable to save prediction' });
  }
}

async function getLeaderboard(req, res) {
  try {
    const { id } = req.params;
    const match = await Match.findOne({ matchId: id }).select('matchId').lean();
    if (!match) {
      return res.status(404).json({ error: 'Match not found' });
    }

    const leaderboard = await getMatchLeaderboard(id);
    return res.status(200).json({ leaderboard });
  } catch (err) {
    console.error('getLeaderboard error:', err.message);
    return res.status(500).json({ error: 'Unable to load leaderboard' });
  }
}

async function getMyPredictions(req, res) {
  try {
    const { id } = req.params;
    const match = await Match.findOne({ matchId: id }).select('matchId').lean();
    if (!match) {
      return res.status(404).json({ error: 'Match not found' });
    }

    const predictions = await Prediction.find({
      matchId: id,
      userId: req.user._id
    })
      .sort({ createdAt: -1 })
      .limit(20)
      .lean();

    return res.status(200).json({ predictions });
  } catch (err) {
    console.error('getMyPredictions error:', err.message);
    return res.status(500).json({ error: 'Unable to load your predictions' });
  }
}

module.exports = {
  createPrediction,
  getLeaderboard,
  getMyPredictions
};
