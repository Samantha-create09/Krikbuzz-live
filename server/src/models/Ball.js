const mongoose = require('mongoose');

const ballSchema = new mongoose.Schema({
  matchId: {
    type: String,
    required: true,
    index: true
  },
  matchRound: {
    type: Number,
    required: true,
    index: true
  },
  seq: {
    type: Number,
    required: true
  },
  innings: {
    type: Number,
    required: true,
    enum: [1, 2]
  },
  over: {
    type: Number,
    required: true
  },
  ballInOver: {
    type: Number,
    required: true
  },
  overLabel: {
    type: String,
    required: true
  },
  battingTeam: {
    type: String,
    required: true
  },
  bowlingTeam: {
    type: String,
    required: true
  },
  batter: {
    type: String,
    required: true
  },
  nonStriker: {
    type: String,
    required: true
  },
  bowler: {
    type: String,
    required: true
  },
  runsBat: {
    type: Number,
    default: 0
  },
  extraType: {
    type: String,
    enum: ['none', 'wide', 'noball', 'bye', 'legbye'],
    default: 'none'
  },
  runsExtra: {
    type: Number,
    default: 0
  },
  totalRuns: {
    type: Number,
    required: true
  },
  isLegal: {
    type: Boolean,
    required: true
  },
  isWicket: {
    type: Boolean,
    default: false
  },
  wicketType: {
    type: String,
    enum: ['bowled', 'caught', 'lbw', 'runout', null],
    default: null
  },
  dismissedBatter: {
    type: String,
    default: null
  },
  commentary: {
    type: String,
    default: ''
  },
  commentarySource: {
    type: String,
    enum: ['fallback', 'ai'],
    default: 'fallback'
  },
  scoreboard: {
    innings: Number,
    battingTeam: String,
    bowlingTeam: String,
    runs: Number,
    wickets: Number,
    legalBalls: Number,
    overs: String,
    runRate: Number,
    target: Number,
    currentOver: Number,
    isOverComplete: Boolean,
    isInningsComplete: Boolean,
    isMatchComplete: Boolean
  },
  createdAt: {
    type: Date,
    default: Date.now
  }
});

ballSchema.index({ matchId: 1, seq: 1 }, { unique: true });

module.exports = mongoose.model('Ball', ballSchema);
