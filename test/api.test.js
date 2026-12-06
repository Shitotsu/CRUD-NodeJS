const assert = require('node:assert/strict');
const test = require('node:test');
const { createApp } = require('../src/app');
const { HttpError } = require('../src/contacts');

test('API JSON: CRUD, validation, routing, and errors', async (t) => {
  const records = new Map();
  let nextId = 1;
  let fail = false;
  const errors = [];
  const contacts = {
    async list() {
      if (fail) throw new Error('database secret');
      return [...records.values()];
    },
    async get(id) {
      if (!records.has(id)) throw new HttpError(404, 'Kontak tidak ditemukan.');
      return records.get(id);
    },
    async create(contact) {
      const record = { id: nextId++, ...contact };
      records.set(record.id, record);
      return record;
    },
    async update(id, contact) {
      await this.get(id);
      const record = { id, ...contact };
      records.set(id, record);
      return record;
    },
    async delete(id) { await this.get(id); records.delete(id); },
  };
  const server = createApp(contacts, { logger: { error: (error) => errors.push(error) } });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;
  const request = (path = '/api/kontak', method = 'GET', body) => fetch(base + path, {
    method,
    headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  assert.deepEqual(await (await request()).json(), { data: [] });
  let response = await request('/api/kontak', 'POST', { nama: ' Ayu 🌻 ', email: ' ayu@example.com ' });
  assert.equal(response.status, 201);
  assert.equal(response.headers.get('location'), '/api/kontak/1');
  assert.deepEqual(await response.json(), { data: { id: 1, nama: 'Ayu 🌻', email: 'ayu@example.com' } });
  assert.equal((await (await request('/api/kontak/1')).json()).data.nama, 'Ayu 🌻');
  response = await request('/api/kontak/1', 'PUT', { nama: 'Budi', email: 'budi@example.com' });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).data.nama, 'Budi');
  assert.equal((await (await request()).json()).data.length, 1);
  for (const body of [null, [], {}, { nama: 42, email: [] }, { nama: '', email: 'a@b.co' },
    { nama: 'a'.repeat(151), email: 'a@b.co' }, { nama: 'Ayu', email: 'invalid' },
    { nama: 'Ayu', email: `${'a'.repeat(250)}@b.co` }]) {
    assert.equal((await request('/api/kontak', 'POST', body)).status, 400);
  }
  for (const id of ['0', '-1', 'abc', '1.5', '4294967296']) {
    assert.equal((await request(`/api/kontak/${id}`)).status, 400);
  }
  assert.equal((await fetch(base + '/api/kontak', { method: 'POST', body: '{}' })).status, 415);
  assert.equal((await fetch(base + '/api/kontak', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{bad',
  })).status, 400);
  assert.equal((await request('/api/kontak', 'POST', { nama: 'x'.repeat(17_000), email: 'a@b.co' })).status, 413);
  response = await request('/api/kontak/1', 'POST', {});
  assert.equal(response.status, 405);
  assert.equal(response.headers.get('allow'), 'GET, PUT, DELETE');
  assert.equal((await request('/unknown')).status, 404);
  assert.equal((await request('/api/kontak/1', 'DELETE')).status, 200);
  assert.deepEqual(await (await request()).json(), { data: [] });
  assert.equal((await request('/api/kontak/1')).status, 404);
  assert.equal((await request('/api/kontak/1', 'PUT', { nama: 'Ayu', email: 'a@b.co' })).status, 404);
  assert.equal((await request('/api/kontak/1', 'DELETE')).status, 404);
  fail = true;
  response = await request();
  assert.equal(response.status, 500);
  assert.deepEqual(await response.json(), { message: 'Terjadi kesalahan pada server.' });
  assert.equal(errors.length, 1);
});
