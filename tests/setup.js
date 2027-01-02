// Gives the tests their own database (<DB_NAME>_test) and upload folder.
// Must be required before anything else, because config/env.js reads the settings once.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
require('dotenv').config({ quiet: true });

const baseName = (process.env.DB_NAME || 'udevs_hub').replace(/_(dev|test)$/, '');
process.env.DB_NAME = `${baseName}_test`;
process.env.NODE_ENV = 'test';
process.env.DB_LOGGING = 'false';
process.env.JWT_SECRET = 'only-for-tests-only-for-tests-only-for-tests';
process.env.STORAGE_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'udevs-hub-test-'));

const { Client } = require('pg');
const env = require('../config/env');

const connect = async (database) => {
  const client = new Client({ host: env.db.host, port: env.db.port, user: env.db.user, password: env.db.password, database });
  await client.connect();
  return client;
};

exports.prepareDatabase = async () => {
  if (!env.db.name.endsWith('_test')) throw new Error('Tests may only run on a database ending in _test');

  const admin = await connect('postgres');
  const { rowCount } = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [env.db.name]);
  if (!rowCount) await admin.query(`CREATE DATABASE "${env.db.name}"`);
  await admin.end();

  const db = await connect(env.db.name);
  await db.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await db.end();

  const cli = path.join(__dirname, '..', 'node_modules', 'sequelize-cli', 'lib', 'sequelize');
  execFileSync(process.execPath, [cli, 'db:migrate'], { cwd: path.join(__dirname, '..'), stdio: 'pipe' });
};

exports.removeUploads = () => fs.rmSync(process.env.STORAGE_DIR, { recursive: true, force: true });
