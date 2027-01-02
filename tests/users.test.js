const { prepareDatabase, removeUploads } = require('./setup'); // must be first
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const app = require('../app');
const sequelize = require('../config/db');
const storage = require('../config/storage');
const { User, ActivityLog } = require('../models/associations');
const { signAccessToken } = require('../utils/jwt');
const { removeExpiredCnicImages } = require('../services/cnicCleanupService');

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(16)]);
let server;
let base;
let admin;
let hr;
let counter = 0;

const makeUser = (role, extra = {}) => {
  counter += 1;
  return User.create({ role, fullName: `${role} ${counter}`, email: `${role}${counter}@test.com`, passwordHash: 'x', ...extra });
};

const nextCnic = () => String(3520200000000 + (counter += 1));

const call = async (user, method, url, body) => {
  const headers = {};
  if (user) headers.Authorization = `Bearer ${signAccessToken(user)}`;
  const isForm = body instanceof FormData;
  if (body && !isForm) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${base}/api/v1/users${url}`, { method, headers, body: isForm || !body ? body : JSON.stringify(body) });
  const isJson = (res.headers.get('content-type') || '').includes('json');
  return { status: res.status, body: isJson ? await res.json() : await res.arrayBuffer() };
};

const form = (fields, images = ['photo', 'cnicFront', 'cnicBack']) => {
  const data = new FormData();
  Object.entries(fields).forEach(([key, value]) => data.append(key, value));
  images.forEach((name) => data.append(name, new Blob([PNG], { type: 'image/png' }), `${name}.png`));
  return data;
};

const createStudent = async () => {
  const cnicNumber = nextCnic();
  const res = await call(admin, 'POST', '', form({
    fullName: 'Student', email: `s${cnicNumber}@test.com`, role: 'student', cnicNumber,
    linkedinUrl: 'https://linkedin.com/in/student', guardianPhone: '03001234567',
  }));
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return User.findByPk(res.body.data.id);
};

const fileExists = (name) => fs.existsSync(path.join(storage.privateDir, name));
const daysAgo = (days) => new Date(Date.now() - days * 24 * 60 * 60 * 1000);

before(async () => {
  await prepareDatabase();
  admin = await makeUser('admin');
  hr = await makeUser('hr');
  await new Promise((resolve) => { server = app.listen(0, resolve); });
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (server) {
    server.closeAllConnections();
    await new Promise((resolve) => { server.close(resolve); });
  }
  await sequelize.close();
  removeUploads();
});

test('the migration has every column of the models', async () => {
  for (const model of [User, ActivityLog]) {
    const table = await sequelize.getQueryInterface().describeTable(model.getTableName());
    const columns = Object.values(model.getAttributes()).map((a) => a.field);
    assert.deepEqual(Object.keys(table).sort(), columns.sort());
    Object.values(model.getAttributes()).forEach((a) => {
      if (!a.primaryKey) assert.equal(table[a.field].allowNull, a.allowNull !== false, `${a.field} allowNull`);
    });
  }
});

test('access: no token 401, wrong role 403, old token 401', async () => {
  const student = await createStudent();
  assert.equal((await call(null, 'GET', '')).status, 401);
  assert.equal((await call(student, 'GET', '')).status, 403);
  assert.equal((await call(hr, 'GET', '')).status, 200);
  assert.equal((await call(hr, 'POST', '', { fullName: 'A', email: 'a@test.com', role: 'hr' })).status, 403);

  const other = await makeUser('hr');
  const old = signAccessToken(other);
  await other.update({ tokenVersion: 1 });
  const res = await fetch(`${base}/api/v1/users`, { headers: { Authorization: `Bearer ${old}` } });
  assert.equal(res.status, 401);
});

test('role is required, and client and employee are gone', async () => {
  const body = { fullName: 'A', email: 'roles@test.com' };
  assert.equal((await call(admin, 'POST', '', body)).status, 422);
  assert.equal((await call(admin, 'POST', '', { ...body, role: 'client' })).status, 422);
  assert.equal((await call(admin, 'POST', '', { ...body, role: 'employee' })).status, 422);
  const ok = await call(admin, 'POST', '', { ...body, role: 'hr' });
  assert.equal(ok.status, 201);
  assert.ok(ok.body.data.temporaryPassword);
  assert.equal(ok.body.data.passwordHash, undefined);
  assert.equal((await call(admin, 'POST', '', { ...body, role: 'hr' })).body.code, 'DUPLICATE');
});

test('one CNIC cannot be used twice in different formats', async () => {
  const body = { fullName: 'A', role: 'hr' };
  const first = await call(admin, 'POST', '', { ...body, email: 'c1@test.com', cnicNumber: '4210112345671' });
  assert.equal(first.body.data.cnicNumber, '42101-1234567-1');
  const second = await call(admin, 'POST', '', { ...body, email: 'c2@test.com', cnicNumber: '42101-1234567-1' });
  assert.equal(second.status, 409);
});

test('limits: LinkedIn 500 characters, password 72 bytes', async () => {
  const body = { fullName: 'A', email: 'limits@test.com', role: 'hr' };
  assert.equal((await call(admin, 'POST', '', { ...body, linkedinUrl: `https://linkedin.com/${'a'.repeat(500)}` })).status, 422);
  assert.equal((await call(admin, 'POST', '', { ...body, password: '\u067e'.repeat(40) })).status, 422);
  assert.equal((await call(admin, 'POST', '', { ...body, password: 'short' })).status, 422);
  assert.equal((await call(admin, 'POST', '', { ...body, password: 'a'.repeat(72) })).status, 201);
});

test('documents: admin and owner see CNIC images, HR sees only the photo', async () => {
  const student = await createStudent();
  const other = await createStudent();
  const get = async (viewer, type) => (await call(viewer, 'GET', `/${student.id}/documents/${type}`)).status;
  assert.deepEqual([await get(admin, 'cnic-front'), await get(admin, 'photo')], [200, 200]);
  assert.deepEqual([await get(student, 'cnic-back'), await get(student, 'photo')], [200, 200]);
  assert.deepEqual([await get(hr, 'cnic-front'), await get(hr, 'cnic-back'), await get(hr, 'photo')], [403, 403, 200]);
  assert.deepEqual([await get(other, 'cnic-front'), await get(other, 'photo')], [403, 403]);
});

test('customers are listed only when asked for', async () => {
  const customer = await makeUser('customer', { interest: 'both' });
  const ids = async (query) => (await call(admin, 'GET', `?limit=100${query}`)).body.data.map((u) => u.id);
  assert.ok(!(await ids('')).includes(customer.id));
  assert.ok((await ids('&role=customer')).includes(customer.id));
});

test('a customer becomes a student only with the student details', async () => {
  const customer = await makeUser('customer');
  assert.equal((await call(admin, 'PATCH', `/${customer.id}`, { role: 'student' })).status, 422);
  const res = await call(admin, 'PATCH', `/${customer.id}`, form({
    role: 'student', cnicNumber: nextCnic(), linkedinUrl: 'https://linkedin.com/in/x', guardianPhone: '03001234567',
  }));
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.data.role, 'student');
  assert.equal(res.body.data.email, customer.email);
});

test('CNIC clean-up: only after 1 month, never for active users, and no second upload', async () => {
  const [active, recent, expired, deleted] = [await createStudent(), await createStudent(), await createStudent(), await createStudent()];
  for (const u of [recent, expired]) assert.equal((await call(admin, 'PATCH', `/${u.id}/status`, { status: 'inactive' })).status, 200);
  assert.equal((await call(admin, 'DELETE', `/${deleted.id}`)).status, 200);
  await recent.reload();
  assert.ok(recent.deactivatedAt);
  await sequelize.query('UPDATE users SET deactivated_at = :at WHERE id = :id', { replacements: { at: daysAgo(20), id: recent.id } });
  await sequelize.query('UPDATE users SET deactivated_at = :at WHERE id = :id', { replacements: { at: daysAgo(40), id: expired.id } });
  await sequelize.query('UPDATE users SET deleted_at = :at WHERE id = :id', { replacements: { at: daysAgo(40), id: deleted.id } });

  assert.equal(await removeExpiredCnicImages(), 2);
  assert.equal(await removeExpiredCnicImages(), 0);
  assert.deepEqual([active, recent].map((u) => fileExists(u.cnicFrontPath) && fileExists(u.cnicBackPath)), [true, true]);
  assert.deepEqual([expired, deleted].map((u) => fileExists(u.cnicFrontPath) || fileExists(u.cnicBackPath)), [false, false]);
  assert.ok(fileExists(expired.photoPath));
  assert.equal(await ActivityLog.count({ where: { action: 'cnic_cleanup', actorId: null } }), 2);

  // Reactivated: stays usable and editable without uploading the CNIC again
  assert.equal((await call(admin, 'PATCH', `/${expired.id}/status`, { status: 'active' })).status, 200);
  const edit = await call(admin, 'PATCH', `/${expired.id}`, { fullName: 'Back Again' });
  assert.equal(edit.status, 200, JSON.stringify(edit.body));
  assert.equal(edit.body.data.deactivatedAt, null);
});

test('admins are protected: self, last admin, history', async () => {
  assert.equal((await call(admin, 'DELETE', `/${admin.id}`)).body.code, 'CANNOT_MODIFY_SELF');
  assert.equal((await call(admin, 'PATCH', `/${admin.id}/status`, { status: 'inactive' })).body.code, 'CANNOT_MODIFY_SELF');
  assert.equal((await call(admin, 'POST', `/${admin.id}/reset-password`, {})).body.code, 'CANNOT_MODIFY_SELF');
  const second = await makeUser('admin');
  assert.equal((await call(second, 'DELETE', `/${admin.id}`)).body.code, 'HAS_HISTORY');
  assert.equal((await call(second, 'PATCH', `/${admin.id}`, { role: 'hr' })).status, 200);
  await admin.reload(); // the request changed the role in the database
  await admin.update({ role: 'admin' });
  assert.equal((await call(admin, 'PATCH', `/${second.id}`, { role: 'hr' })).status, 200);
});

test('a failed request leaves no uploaded files behind', async () => {
  const count = () => fs.readdirSync(storage.privateDir).length;
  const start = count();
  assert.equal((await call(admin, 'POST', '', form({ fullName: 'A', email: 'not-an-email', role: 'hr' }))).status, 422);
  assert.equal(count(), start);
});
