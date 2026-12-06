const assert = require('node:assert/strict');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { resolve } = require('node:path');
const test = require('node:test');
const mysql = require('mysql2/promise');
const { createCipher } = require('../src/stream-xor');

const execute = promisify(execFile);
const root = resolve(__dirname, '..');

test('CRUD CLI pada MySQL: ciphertext, dekripsi, update, integritas, delete', async () => {
  try { process.loadEnvFile(resolve(root, '.env')); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  const cipher = createCipher(process.env.XOR_KEY);
  const connection = await mysql.createConnection({
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME || 'crud_stream_xor',
    allowPublicKeyRetrieval: ['127.0.0.1', '::1'].includes(process.env.DB_HOST || '127.0.0.1'),
  });
  const cli = (...args) => execute(process.execPath, ['src/cli.js', ...args], { cwd: root, env: process.env });
  let id;
  try {
    const created = await cli('create', 'Ayu 🌻 Integrasi', 'ayu.integration@example.com');
    id = Number(created.stdout.match(/ID (\d+)/)[1]);
    const [[stored]] = await connection.execute('SELECT * FROM kontak WHERE id = ?', [id]);
    assert.equal(stored.nonce.length, 16);
    assert.equal(stored.tag.length, 32);
    assert.equal(stored.ciphertext.includes(Buffer.from('ayu.integration@example.com')), false);
    assert.deepEqual(JSON.parse(cipher.decrypt(stored)), {
      nama: 'Ayu 🌻 Integrasi', email: 'ayu.integration@example.com',
    });
    assert.match((await cli('read', String(id))).stdout, /Ayu 🌻 Integrasi/);
    assert.match((await cli('read')).stdout, /ayu.integration@example.com/);
    await cli('update', String(id), 'Budi Integrasi', 'budi.integration@example.com');
    const [[updated]] = await connection.execute('SELECT * FROM kontak WHERE id = ?', [id]);
    assert.notDeepEqual(updated.nonce, stored.nonce);
    assert.equal(JSON.parse(cipher.decrypt(updated)).nama, 'Budi Integrasi');
    assert.match((await cli('read', String(id))).stdout, /budi.integration@example.com/);
    await assert.rejects(cli('read', String(id), 'argumen-berlebih'), /jumlah argumen tidak valid/);
    await assert.rejects(cli('update', String(id), 'Budi', 'email-tidak-valid'), /email yang valid/);
    const damaged = Buffer.from(updated.ciphertext);
    damaged[0] ^= 1;
    await connection.execute('UPDATE kontak SET ciphertext = ? WHERE id = ?', [damaged, id]);
    await assert.rejects(cli('read', String(id)), /Verifikasi data gagal/);
    await cli('delete', String(id));
    const [[count]] = await connection.execute('SELECT COUNT(*) AS total FROM kontak WHERE id = ?', [id]);
    assert.equal(count.total, 0);
    await assert.rejects(cli('read', String(id)), /tidak ditemukan/);
    await assert.rejects(cli('update', String(id), 'Budi', 'budi@example.com'), /tidak ditemukan/);
    await assert.rejects(cli('delete', String(id)), /tidak ditemukan/);
  } finally {
    if (id) await connection.execute('DELETE FROM kontak WHERE id = ?', [id]);
    await connection.end();
  }
});
