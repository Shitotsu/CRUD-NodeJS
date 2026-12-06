const { createCipher } = require('./stream-xor');

const help = `Penggunaan:
  npm start -- create "<nama>" "<email>"
  npm start -- read [id]
  npm start -- update <id> "<nama>" "<email>"
  npm start -- delete <id>
  npm start -- help`;

function parseId(value) {
  const id = Number(value);
  if (!/^[1-9][0-9]*$/.test(value) || id > 4_294_967_295) {
    throw new Error('ID harus berupa bilangan bulat antara 1 dan 4294967295.');
  }
  return id;
}

function parseContact(nameInput, emailInput) {
  const nama = nameInput.trim();
  const email = emailInput.trim();
  if (!nama || nama.length > 150) {
    throw new Error('Nama wajib diisi dengan maksimal 150 karakter.');
  }
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error('Masukkan alamat email yang valid dengan maksimal 254 karakter.');
  }
  return { nama, email };
}

function parseCommand([command, ...args]) {
  const arities = { create: [2], read: [0, 1], update: [3], delete: [1] };
  if (!Object.hasOwn(arities, command) || !arities[command].includes(args.length)) {
    throw new Error(`Perintah atau jumlah argumen tidak valid.\n${help}`);
  }

  const id = command !== 'create' && args.length ? parseId(args[0]) : undefined;
  let contact;
  if (command === 'create') contact = parseContact(...args);
  if (command === 'update') contact = parseContact(...args.slice(1));
  return { command, id, contact };
}

async function runCommand(connection, cipher, { command, id, contact }) {
  switch (command) {
    case 'create': {
      const { nonce, ciphertext, tag } = cipher.encrypt(JSON.stringify(contact));
      const [result] = await connection.execute(
        'INSERT INTO kontak (nonce, ciphertext, tag) VALUES (?, ?, ?)',
        [nonce, ciphertext, tag],
      );
      console.log(`Kontak dibuat dengan ID ${result.insertId}.`);
      break;
    }
    case 'read': {
      const [rows] = id === undefined
        ? await connection.execute('SELECT id, nonce, ciphertext, tag FROM kontak ORDER BY id')
        : await connection.execute('SELECT id, nonce, ciphertext, tag FROM kontak WHERE id = ?', [id]);
      if (id !== undefined && rows.length === 0) throw new Error(`Kontak ID ${id} tidak ditemukan.`);
      if (rows.length === 0) {
        console.log('Belum ada kontak.');
        break;
      }
      console.table(rows.map((row) => ({
        id: row.id,
        ...JSON.parse(cipher.decrypt(row)),
      })));
      break;
    }
    case 'update': {
      const { nonce, ciphertext, tag } = cipher.encrypt(JSON.stringify(contact));
      const [result] = await connection.execute(
        'UPDATE kontak SET nonce = ?, ciphertext = ?, tag = ? WHERE id = ?',
        [nonce, ciphertext, tag, id],
      );
      if (result.affectedRows === 0) throw new Error(`Kontak ID ${id} tidak ditemukan.`);
      console.log(`Kontak ID ${id} diperbarui.`);
      break;
    }
    case 'delete': {
      const [result] = await connection.execute('DELETE FROM kontak WHERE id = ?', [id]);
      if (result.affectedRows === 0) throw new Error(`Kontak ID ${id} tidak ditemukan.`);
      console.log(`Kontak ID ${id} dihapus.`);
      break;
    }
  }
}

async function main(args) {
  if (args.length === 0 || (args.length === 1 && ['help', '--help', '-h'].includes(args[0]))) {
    console.log(help);
    return;
  }

  const operation = parseCommand(args);
  try {
    process.loadEnvFile();
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  const cipher = createCipher(process.env.XOR_KEY);
  if (!process.env.DB_USER) throw new Error('Isi DB_USER di berkas .env.');
  const port = Number(process.env.DB_PORT ?? 3306);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('DB_PORT harus berupa bilangan bulat antara 1 dan 65535.');
  }

  const host = process.env.DB_HOST || '127.0.0.1';
  const connection = await require('mysql2/promise').createConnection({
    host,
    port,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME || 'crud_stream_xor',
    // MySQL 8 dapat meminta kunci RSA saat autentikasi pertama melalui TCP lokal.
    allowPublicKeyRetrieval: ['127.0.0.1', '::1'].includes(host),
  });

  try {
    await runCommand(connection, cipher, operation);
  } finally {
    await connection.end();
  }
}

main(process.argv.slice(2)).catch((error) => {
  console.error(`Gagal: ${error.message}`);
  process.exitCode = 1;
});
