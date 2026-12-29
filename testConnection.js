const sequelize = require('./config/db');
require('./models/associations');

const hint = (code) =>
  ({
    '28P01': 'Wrong DB_PASSWORD (or DB_USER) in .env.',
    '3D000': 'The database in DB_NAME does not exist. Create it in pgAdmin first.',
    ECONNREFUSED: 'PostgreSQL is not running, or DB_HOST/DB_PORT is wrong.',
  }[code]);

(async () => {
  try {
    await sequelize.authenticate();
    console.log('Connection has been established successfully.');
  } catch (error) {
    const code = error.original && error.original.code;
    console.error('Unable to connect to the database:', error.message);
    if (hint(code)) console.error('Hint:', hint(code));
    process.exitCode = 1;
  } finally {
    await sequelize.close();
  }
})();
