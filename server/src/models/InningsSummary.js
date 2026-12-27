const mongoose = require('mongoose');

const inningsSummarySchema = new mongoose.Schema({
  matchId: {
    type: String,
    required: true,
    index: true
  },
  matchRound: {
    type: Number,
    required: true
  },
  innings: {
    type: Number,
    required: true,
    enum: [1, 2]
  },
  battingTeam: {
    type: String,
    required: true
  },
  bowlingTeam: {
    type: String,
    required: true
  },
  scoreLine: {
    type: String,
    required: true
  },
  summary: {
    type: String,
    required: true
  },
  highlights: {
    type: [String],
    required: true
  },
  source: {
    type: String,
    enum: ['ai', 'fallback'],
    default: 'fallback'
  },
  createdAt: {
    type: Date,
    default: Date.now
  }
});

inningsSummarySchema.index(
  { matchId: 1, matchRound: 1, innings: 1 },
  { unique: true }
);

module.exports = mongoose.model('InningsSummary', inningsSummarySchema);
