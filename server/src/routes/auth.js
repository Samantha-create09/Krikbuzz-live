const express = require('express');
const {
  signup,
  login,
  me,
  adminCheck
} = require('../controllers/authController');
const { requireAuth, requireRole } = require('../middleware/auth');

const router = express.Router();

router.post('/signup', signup);
router.post('/login', login);
router.get('/me', requireAuth, me);
router.get('/admin-check', requireAuth, requireRole('admin'), adminCheck);

module.exports = router;
