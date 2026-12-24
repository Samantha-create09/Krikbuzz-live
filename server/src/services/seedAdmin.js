const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');
const User = require('../models/User');

const DEFAULT_ADMIN_EMAIL = 'admin@krikbuzz.live';
const DEFAULT_ADMIN_PASSWORD = 'AdminPassword123!';

async function seedAdmin() {
  if (mongoose.connection.readyState !== 1) {
    console.warn('MongoDB is not connected. Skipping admin seed.');
    return null;
  }

  const isProduction = process.env.NODE_ENV === 'production';
  const rawEmail =
    process.env.ADMIN_EMAIL || (isProduction ? '' : DEFAULT_ADMIN_EMAIL);
  const password =
    process.env.ADMIN_PASSWORD || (isProduction ? '' : DEFAULT_ADMIN_PASSWORD);

  if (!rawEmail || !password) {
    console.warn(
      'ADMIN_EMAIL or ADMIN_PASSWORD not set in production. Skipping admin seed.'
    );
    return null;
  }

  const email = rawEmail.trim().toLowerCase();

  try {
    const existing = await User.findOne({ email });
    if (existing) {
      return existing;
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const admin = await User.create({
      name: 'Krikbuzz Admin',
      email,
      passwordHash,
      role: 'admin'
    });

    console.log(`Seeded default admin account: ${email}`);
    return admin;
  } catch (err) {
    console.error('Failed to seed admin account:', err.message);
    return null;
  }
}

module.exports = seedAdmin;
