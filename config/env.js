require('dotenv').config();

const required = ['DB_NAME', 'DB_USER', 'DB_PASSWORD', 'DB_HOST', 'JWT_SECRET'];
const missing = required.filter((k) => !process.env[k]);
if (missing.length) {
  throw new Error(
    `Missing values in .env: ${missing.join(', ')}. Open the .env file and fill them in.`
  );
}

module.exports = {
  nodeEnv: process.env.NODE_ENV || 'development',
  // PORT_NAME is accepted too because the template project used that name
  port: Number(process.env.PORT || process.env.PORT_NAME) || 5000,
  db: {
    name: process.env.DB_NAME,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT) || 5432,
    logging: process.env.DB_LOGGING === 'true', // set true to print every SQL query
  },
  jwtSecret: process.env.JWT_SECRET,
  // Frontend addresses that may call the API, separated by commas
  corsOrigins: (process.env.CORS_ORIGIN || 'http://localhost:5173').split(',').map((o) => o.trim()).filter(Boolean),
};
