const mongoose = require('mongoose');

const predictionSchema = new mongoose.Schema(
  {
    matchId: {
      type: String,
      required: true,
      index: true
    },
    // Include matchRound so fans can predict overs 1..5 again after the demo match loops.
    matchRound: {
      type: Number,
      required: true,
      index: true
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true
    },
    userName: {
      type: String,
      required: true,
      trim: true
    },
    innings: {
      type: Number,
      required: true,
      enum: [1, 2]
    },
    over: {
      type: Number,
      required: true,
      min: 1
    },
    bucket: {
      type: String,
      required: true,
      enum: ['0-5', '6-10', '11+']
    },
    status: {
      type: String,
      enum: ['pending', 'scored'],
      default: 'pending'
    },
    actualRuns: {
      type: Number,
      default: null
    },
    actualBucket: {
      type: String,
      enum: ['0-5', '6-10', '11+', null],
      default: null
    },
    points: {
      type: Number,
      default: 0
    }
  },
  {
    timestamps: true
  }
);

// Enforces "one prediction per fan per over" within a round at the DB level
// so concurrent double-clicks can never insert duplicate predictions.
predictionSchema.index(
  { matchId: 1, matchRound: 1, userId: 1, innings: 1, over: 1 },
  { unique: true }
);

module.exports = mongoose.model('Prediction', predictionSchema);
