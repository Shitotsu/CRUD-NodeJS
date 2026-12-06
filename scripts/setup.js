const { readFileSync, writeFileSync } = require('node:fs');
const { randomBytes } = require('node:crypto');
const { resolve } = require('node:path');

const path = resolve(__dirname, '../.env');
let contents;
try {
  contents = readFileSync(path, 'utf8');
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
  contents = readFileSync(resolve(__dirname, '../.env.example'), 'utf8');
}

// Jangan mengganti kunci yang sudah digunakan untuk mengenkripsi database.
const keyLine = contents.match(/^XOR_KEY=(.*)$/m);
if (!keyLine || !keyLine[1].trim() || ['""', "''"].includes(keyLine[1].trim())) {
  const setting = `XOR_KEY=${randomBytes(32).toString('hex')}`;
  contents = keyLine ? contents.replace(/^XOR_KEY=.*$/m, setting) : `${contents.trimEnd()}\n${setting}\n`;
  writeFileSync(path, contents, { mode: 0o600 });
  console.log('.env siap dengan kunci Stream XOR acak. Simpan kunci untuk membaca data kembali.');
} else {
  console.log('.env sudah memiliki XOR_KEY; konfigurasi dipertahankan.');
}
