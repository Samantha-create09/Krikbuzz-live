const mongoose = require('mongoose');

const matchSchema = new mongoose.Schema(
  {
    matchId: {
      type: String,
      required: true,
      unique: true,
      trim: true
    },
    title: {
      type: String,
      default: 'IND vs AUS · Live T20 Demo'
    },
    teamA: {
      type: String,
      default: 'India'
    },
    teamB: {
      type: String,
      default: 'Australia'
    },
    teamAShort: {
      type: String,
      default: 'IND'
    },
    teamBShort: {
      type: String,
      default: 'AUS'
    },
    status: {
      type: String,
      enum: ['live', 'innings_break', 'completed'],
      default: 'live'
    },
    oversPerInnings: {
      type: Number,
      default: 5
    },
    matchRound: {
      type: Number,
      default: 1
    },
    lastSeq: {
      type: Number,
      default: 0
    },
    currentInnings: {
      type: Number,
      default: 1
    },
    battingTeam: {
      type: String,
      default: 'India'
    },
    bowlingTeam: {
      type: String,
      default: 'Australia'
    },
    runs: {
      type: Number,
      default: 0
    },
    wickets: {
      type: Number,
      default: 0
    },
    legalBalls: {
      type: Number,
      default: 0
    },
    target: {
      type: Number,
      default: null
    },
    striker: {
      type: String,
      default: ''
    },
    nonStriker: {
      type: String,
      default: ''
    },
    bowler: {
      type: String,
      default: ''
    },
    battingOrderIndex: {
      type: Number,
      default: 2
    },
    lastResultText: {
      type: String,
      default: ''
    }
  },
  {
    timestamps: true
  }
);

module.exports = mongoose.model('Match', matchSchema);
