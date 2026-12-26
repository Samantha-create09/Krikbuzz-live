const express = require('express');
const {
  listMatches,
  getMatchBalls,
  simulateBall
} = require('../controllers/matchController');
const {
  createPrediction,
  getLeaderboard,
  getMyPredictions
} = require('../controllers/predictionController');
const { requireAuth, requireRole } = require('../middleware/auth');

const router = express.Router();

router.get('/', listMatches);
router.get('/:id/balls', getMatchBalls);
router.post('/:id/simulate', requireAuth, requireRole('admin'), simulateBall);

router.post('/:id/predictions', requireAuth, createPrediction);
router.get('/:id/predictions/me', requireAuth, getMyPredictions);
router.get('/:id/leaderboard', getLeaderboard);

module.exports = router;
