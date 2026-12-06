const assert = require('node:assert/strict');
const test = require('node:test');
const { createCipher } = require('../src/stream-xor');

const cipher = createCipher('a7'.repeat(32));

test('mendekripsi teks UTF-8 yang melintasi beberapa blok keystream', () => {
  const plaintext = JSON.stringify({ nama: 'Ayu 🌻'.repeat(12), email: 'ayu@example.com' });
  const encrypted = cipher.encrypt(plaintext);

  assert.equal(encrypted.ciphertext.length, Buffer.byteLength(plaintext));
  assert.notDeepEqual(encrypted.ciphertext, Buffer.from(plaintext));
  assert.equal(cipher.decrypt(encrypted), plaintext);
});

test('enkripsi ulang menghasilkan nonce dan ciphertext baru', () => {
  const first = cipher.encrypt('Kontak yang sama');
  const second = cipher.encrypt('Kontak yang sama');

  assert.notDeepEqual(first.nonce, second.nonce);
  assert.notDeepEqual(first.ciphertext, second.ciphertext);
});

test('menolak perubahan ciphertext dan kunci yang berbeda', () => {
  const encrypted = cipher.encrypt('Kontak uji');
  const tampered = Buffer.from(encrypted.ciphertext);
  tampered[0] ^= 1;

  assert.throws(
    () => cipher.decrypt({ ...encrypted, ciphertext: tampered }),
    /Verifikasi data gagal/,
  );
  assert.throws(
    () => createCipher('b8'.repeat(32)).decrypt(encrypted),
    /Verifikasi data gagal/,
  );
});
