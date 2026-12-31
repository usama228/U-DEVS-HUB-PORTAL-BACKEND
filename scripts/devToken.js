// Prints a temporary login token for local testing, until POST /auth/login exists.
//   npm run dev:token                      -> first active admin
//   npm run dev:token -- someone@mail.com  -> that user (any role)
const jwt = require('jsonwebtoken');
const env = require('../config/env');
const sequelize = require('../config/db');
const { User } = require('../models/associations');

const EXPIRES_IN = '8h';

(async () => {
  try {
    if (env.nodeEnv !== 'development') throw new Error('This script only runs when NODE_ENV is development');
    if (!env.jwtSecret) throw new Error('JWT_SECRET is missing in .env');

    const email = (process.argv[2] || '').trim().toLowerCase();
    const where = email ? { email } : { role: 'admin', status: 'active' };
    const user = await User.findOne({ where, order: [['createdAt', 'ASC']] });
    if (!user) throw new Error(email ? `No user with email ${email}` : 'No active admin found. Run: npm run seed');
    if (!user.isActive()) throw new Error(`${user.email} is inactive`);

    // Same claims as signAccessToken in utils/jwt.js, only with a longer life
    const token = jwt.sign({ role: user.role, tokenVersion: user.tokenVersion }, env.jwtSecret, {
      subject: user.id,
      expiresIn: EXPIRES_IN,
      algorithm: 'HS256',
    });
    console.log(`Token for ${user.email} (${user.role}), valid for ${EXPIRES_IN}:\n\n${token}\n`);
  } catch (error) {
    console.error('Could not create token:', error.message);
    process.exitCode = 1;
  } finally {
    await sequelize.close();
  }
})();
