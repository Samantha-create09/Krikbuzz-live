const Match = require('../models/Match');
const Ball = require('../models/Ball');
const { buildScoreboardFromMatch } = require('../services/scorecard');
const { simulateNextBall } = require('../services/ballSimulator');

async function listMatches(req, res) {
  try {
    const matches = await Match.find().sort({ createdAt: 1 }).lean();

    const formatted = matches.map((match) => {
      const scoreboard = buildScoreboardFromMatch(match);
      return {
        matchId: match.matchId,
        title: match.title,
        teamA: match.teamA,
        teamB: match.teamB,
        teamAShort: match.teamAShort,
        teamBShort: match.teamBShort,
        status: match.status,
        matchRound: match.matchRound,
        lastSeq: match.lastSeq,
        scoreboard
      };
    });

    return res.status(200).json({ matches: formatted });
  } catch (err) {
    console.error('listMatches error:', err.message);
    return res.status(500).json({ error: 'Unable to load matches' });
  }
}

async function getMatchBalls(req, res) {
  try {
    const { id } = req.params;
    const rawSince = req.query.since;
    let since = 0;

    if (rawSince !== undefined && rawSince !== '') {
      const sinceText = String(rawSince).trim();
      if (!/^\d+$/.test(sinceText)) {
        return res.status(400).json({ error: 'Invalid since parameter' });
      }
      since = Number(sinceText);
      if (!Number.isSafeInteger(since) || since < 0) {
        return res.status(400).json({ error: 'Invalid since parameter' });
      }
    }

    const match = await Match.findOne({ matchId: id }).select('matchId').lean();
    if (!match) {
      return res.status(404).json({ error: 'Match not found' });
    }

    const balls = await Ball.find({
      matchId: id,
      seq: { $gt: since }
    })
      .sort({ seq: 1 })
      .lean();

    return res.status(200).json({ balls });
  } catch (err) {
    console.error('getMatchBalls error:', err.message);
    return res.status(500).json({ error: 'Unable to load match balls' });
  }
}

async function simulateBall(req, res) {
  try {
    const { id } = req.params;
    const match = await Match.findOne({ matchId: id }).select('matchId').lean();
    if (!match) {
      return res.status(404).json({ error: 'Match not found' });
    }

    const result = await simulateNextBall(id, req.body || {});
    return res.status(201).json(result);
  } catch (err) {
    if (err.status === 404) {
      return res.status(404).json({ error: err.message });
    }
    console.error('simulateBall error:', err.message);
    return res.status(500).json({ error: 'Unable to simulate ball' });
  }
}

module.exports = {
  listMatches,
  getMatchBalls,
  simulateBall
};
