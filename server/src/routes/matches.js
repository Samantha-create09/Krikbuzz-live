const express = require('express');
const {
  listMatches,
  getMatchBalls,
  simulateBall
} = require('../controllers/matchController');
const { requireAuth, requireRole } = require('../middleware/auth');

const router = express.Router();

router.get('/', listMatches);
router.get('/:id/balls', getMatchBalls);
router.post('/:id/simulate', requireAuth, requireRole('admin'), simulateBall);

module.exports = router;
