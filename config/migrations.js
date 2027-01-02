// Settings for sequelize-cli. The values come from .env, whatever NODE_ENV is.
const { db } = require('./env');

const settings = {
  username: db.user,
  password: db.password,
  database: db.name,
  host: db.host,
  port: db.port,
  dialect: 'postgres',
};

module.exports = { development: settings, test: settings, staging: settings, production: settings };
