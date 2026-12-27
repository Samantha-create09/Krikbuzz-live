const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const User = require('../models/User');

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function signToken(user) {
  const secret = process.env.JWT_SECRET;
  if (!secret) {
    throw new Error('JWT_SECRET is not configured');
  }

  return jwt.sign(
    {
      sub: user._id.toString(),
      role: user.role
    },
    secret,
    { expiresIn: '7d' }
  );
}

async function signup(req, res) {
  try {
    const { name, email, password } = req.body || {};

    const cleanName = typeof name === 'string' ? name.trim() : '';
    const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
    const cleanPassword = typeof password === 'string' ? password : '';

    if (!cleanName) {
      return res.status(400).json({ error: 'Name is required' });
    }

    if (!cleanEmail || !EMAIL_REGEX.test(cleanEmail)) {
      return res.status(400).json({ error: 'Please provide a valid email address' });
    }

    if (cleanPassword.length < 6) {
      return res
        .status(400)
        .json({ error: 'Password must be at least 6 characters' });
    }

    const existing = await User.findOne({ email: cleanEmail });
    if (existing) {
      return res.status(409).json({ error: 'Email already registered' });
    }

    // Cost factor 10 balances strong brute-force resistance against fast login latency.
    const passwordHash = await bcrypt.hash(cleanPassword, 10);

    // Always force role to 'fan' on public signup so callers cannot self-escalate to 'admin'.
    const user = await User.create({
      name: cleanName,
      email: cleanEmail,
      passwordHash,
      role: 'fan'
    });

    const token = signToken(user);

    return res.status(201).json({
      token,
      user: user.toPublicJSON()
    });
  } catch (err) {
    if (err && err.code === 11000) {
      return res.status(409).json({ error: 'Email already registered' });
    }
    console.error('Signup error:', err.message);
    return res.status(500).json({ error: 'Unable to create account' });
  }
}

async function login(req, res) {
  try {
    const { email, password } = req.body || {};

    const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
    const cleanPassword = typeof password === 'string' ? password : '';

    if (!cleanEmail || !cleanPassword) {
      return res.status(400).json({ error: 'Email and password are required' });
    }

    const user = await User.findOne({ email: cleanEmail });
    if (!user) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }

    const isMatch = await bcrypt.compare(cleanPassword, user.passwordHash);
    if (!isMatch) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }

    const token = signToken(user);

    return res.status(200).json({
      token,
      user: user.toPublicJSON()
    });
  } catch (err) {
    console.error('Login error:', err.message);
    return res.status(500).json({ error: 'Unable to log in' });
  }
}

function me(req, res) {
  return res.status(200).json({ user: req.user.toPublicJSON() });
}

function adminCheck(req, res) {
  return res.status(200).json({ ok: true, role: req.user.role });
}

module.exports = {
  signup,
  login,
  me,
  adminCheck
};
