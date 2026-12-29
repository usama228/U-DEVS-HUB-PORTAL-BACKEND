const sequelize = require('./config/db');
const { User } = require('./models/associations');

// Names come from the spec. Emails and passwords come from .env.
const ADMINS = [
  { fullName: 'Usama', emailKey: 'SEED_USAMA_EMAIL', passwordKey: 'SEED_USAMA_PASSWORD' },
  { fullName: 'UDevs HR', emailKey: 'SEED_HR_EMAIL', passwordKey: 'SEED_HR_PASSWORD' },
  { fullName: 'UDevs Admin', emailKey: 'SEED_ADMIN_EMAIL', passwordKey: 'SEED_ADMIN_PASSWORD' },
];

(async () => {
  try {
    // Check .env first so a missing value gives a clear message
    const admins = ADMINS.map((a) => {
      const email = (process.env[a.emailKey] || '').trim().toLowerCase();
      const password = process.env[a.passwordKey] || '';
      if (!email || password.length < 8) {
        throw new Error(`Set ${a.emailKey} and ${a.passwordKey} (8+ characters) in .env`);
      }
      return { fullName: a.fullName, email, password };
    });

    await sequelize.sync(); // creates missing tables only; never drops anything

    for (const a of admins) {
      // paranoid:false also finds soft-deleted rows, which still hold the unique email
      const existing = await User.findOne({ where: { email: a.email }, paranoid: false });
      if (existing) {
        console.log(`Skipped (already exists): ${a.email}`);
        continue;
      }

      await User.create({
        role: 'admin',
        fullName: a.fullName,
        email: a.email,
        passwordHash: await User.hashPassword(a.password),
      });
      console.log(`Created admin: ${a.email}`);
    }
    console.log('Seeding finished.');
  } catch (error) {
    console.error('Seeding failed:', error.message);
    process.exitCode = 1;
  } finally {
    await sequelize.close();
  }
})();
