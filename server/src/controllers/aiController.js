const Match = require('../models/Match');
const { answerMatchQuestion } = require('../services/askMatchService');
const { getRecentSummaries } = require('../services/inningsSummaryService');

async function askMatch(req, res) {
  try {
    const { id } = req.params;
    const rawQuestion = req.body && req.body.question;
    const question = typeof rawQuestion === 'string' ? rawQuestion.trim() : '';

    const match = await Match.findOne({ matchId: id }).select('matchId').lean();
    if (!match) {
      return res.status(404).json({ error: 'Match not found' });
    }

    if (!question || question.length > 300) {
      return res
        .status(400)
        .json({ error: 'Question is required (1-300 characters)' });
    }

    const result = await answerMatchQuestion(id, question);
    return res.status(200).json({
      answer: result.answer,
      grounded: true,
      source: result.source
    });
  } catch (err) {
    if (err.status === 404) {
      return res.status(404).json({ error: err.message });
    }
    console.error('askMatch error:', err.message);
    return res.status(500).json({ error: 'Unable to answer question right now' });
  }
}

async function listSummaries(req, res) {
  try {
    const { id } = req.params;
    const match = await Match.findOne({ matchId: id }).select('matchId').lean();
    if (!match) {
      return res.status(404).json({ error: 'Match not found' });
    }

    const summaries = await getRecentSummaries(id, 4);
    return res.status(200).json({ summaries });
  } catch (err) {
    console.error('listSummaries error:', err.message);
    return res.status(500).json({ error: 'Unable to load innings summaries' });
  }
}

module.exports = {
  askMatch,
  listSummaries
};
