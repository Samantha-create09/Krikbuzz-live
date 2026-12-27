const jwt = require('jsonwebtoken');
const User = require('../models/User');

// Verify the Bearer JWT signature and re-load the user from MongoDB (minus passwordHash)
// so revoked or deleted accounts lose access immediately.
async function requireAuth(req, res, next) {
  const header = req.headers.authorization || '';
  const [scheme, token] = header.split(' ');

  if (scheme !== 'Bearer' || !token) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  try {
    const secret = process.env.JWT_SECRET;
    if (!secret) {
      throw new Error('JWT_SECRET is not configured');
    }

    const payload = jwt.verify(token, secret);
    const user = await User.findById(payload.sub).select('-passwordHash');

    if (!user) {
      return res.status(401).json({ error: 'Unauthorized' });
    }

    req.user = user;
    return next();
  } catch (err) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
}

// Enforce role checks on the server after requireAuth — never trust role flags sent by the client.
function requireRole(role) {
  return (req, res, next) => {
    if (!req.user || req.user.role !== role) {
      const message =
        role === 'admin'
          ? 'Forbidden: admin access required'
          : 'Forbidden: insufficient permissions';
      return res.status(403).json({ error: message });
    }
    return next();
  };
}

module.exports = {
  requireAuth,
  requireRole
};
