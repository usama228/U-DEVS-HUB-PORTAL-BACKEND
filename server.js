const app = require('./app');
const env = require('./config/env');
const sequelize = require('./config/db');
const { removeExpiredCnicImages } = require('./services/cnicCleanupService');

const ONE_DAY = 24 * 60 * 60 * 1000;

const runCleanup = () =>
  removeExpiredCnicImages()
    .then((count) => count && console.log(`Deleted expired CNIC images of ${count} user(s)`))
    .catch((err) => console.error('CNIC clean-up failed:', err.message));

(async () => {
  try {
    await sequelize.authenticate();
    const tables = await sequelize.getQueryInterface().showAllTables();
    if (!tables.includes('users')) throw new Error('The database has no tables yet. Run: npm run migrate');

    app.listen(env.port, () => console.log(`Server running on http://localhost:${env.port}`));
    runCleanup();
    setInterval(runCleanup, ONE_DAY);
  } catch (err) {
    console.error('Could not start:', err.message);
    process.exit(1);
  }
})();
