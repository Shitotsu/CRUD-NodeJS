const assert = require('node:assert/strict');
const test = require('node:test');
const mysql = require('mysql2/promise');
const { createCipher } = require('../src/stream-xor');
const { createContacts } = require('../src/contacts');
const { loadConfig } = require('../src/config');
const { createApp } = require('../src/app');

test('CRUD HTTP pada MySQL: ciphertext, dekripsi, update, integritas, delete', async () => {
  const config = loadConfig();
  const cipher = createCipher(config.key);
  const database = mysql.createPool(config.database);
  const errors = [];
  const server = createApp(createContacts(database, cipher), { logger: { error: (error) => errors.push(error) } });
  let id;
  try {
    await database.execute('SELECT id FROM kontak LIMIT 0');
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const base = `http://127.0.0.1:${server.address().port}/api/kontak`;
    const request = (path = '', method = 'GET', body) => fetch(base + path, {
      method, headers: { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const contact = { nama: 'Ayu 🌻 Integrasi', email: 'ayu.integration@example.com' };
    const created = await request('', 'POST', contact);
    assert.equal(created.status, 201);
    id = (await created.json()).data.id;
    const [[stored]] = await database.execute('SELECT * FROM kontak WHERE id = ?', [id]);
    assert.equal(stored.nonce.length, 16);
    assert.equal(stored.tag.length, 32);
    assert.equal(stored.ciphertext.includes(Buffer.from(contact.email)), false);
    assert.deepEqual(JSON.parse(cipher.decrypt(stored)), contact);
    assert.deepEqual(await (await request(`/${id}`)).json(), { data: { id, ...contact } });
    assert.ok((await (await request()).json()).data.some((record) => record.id === id));
    const updatedContact = { nama: 'Budi Integrasi', email: 'budi.integration@example.com' };
    assert.equal((await request(`/${id}`, 'PUT', updatedContact)).status, 200);
    const [[updated]] = await database.execute('SELECT * FROM kontak WHERE id = ?', [id]);
    assert.notDeepEqual(updated.nonce, stored.nonce);
    assert.deepEqual(JSON.parse(cipher.decrypt(updated)), updatedContact);
    assert.deepEqual(await (await request(`/${id}`)).json(), { data: { id, ...updatedContact } });
    const damaged = Buffer.from(updated.ciphertext);
    damaged[0] ^= 1;
    await database.execute('UPDATE kontak SET ciphertext = ? WHERE id = ?', [damaged, id]);
    assert.equal((await request(`/${id}`)).status, 500);
    assert.match(errors[0].message, /Verifikasi data gagal/);
    assert.equal((await request(`/${id}`, 'DELETE')).status, 200);
    const [[count]] = await database.execute('SELECT COUNT(*) AS total FROM kontak WHERE id = ?', [id]);
    assert.equal(count.total, 0);
    assert.equal((await request(`/${id}`)).status, 404);
    assert.equal((await request(`/${id}`, 'PUT', contact)).status, 404);
    assert.equal((await request(`/${id}`, 'DELETE')).status, 404);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    try {
      if (id) await database.execute('DELETE FROM kontak WHERE id = ?', [id]);
    } finally { await database.end(); }
  }
});
