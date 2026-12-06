class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function parseId(value) {
  if (!/^[1-9][0-9]*$/.test(value) || Number(value) > 4_294_967_295) {
    throw new HttpError(400, 'ID harus berupa bilangan bulat antara 1 dan 4294967295.');
  }
  return Number(value);
}

function parseContact(input) {
  if (!input || Array.isArray(input) || typeof input.nama !== 'string' || typeof input.email !== 'string') {
    throw new HttpError(400, 'Body harus berupa objek JSON dengan nama dan email berupa string.');
  }
  const nama = input.nama.trim();
  const email = input.email.trim();
  if (!nama || nama.length > 150) {
    throw new HttpError(400, 'Nama wajib diisi dengan maksimal 150 karakter.');
  }
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new HttpError(400, 'Masukkan alamat email yang valid dengan maksimal 254 karakter.');
  }
  return { nama, email };
}

function createContacts(database, cipher) {
  const decode = (row) => ({ id: row.id, ...JSON.parse(cipher.decrypt(row)) });
  const notFound = (id) => new HttpError(404, `Kontak ID ${id} tidak ditemukan.`);
  return {
    async list() {
      const [rows] = await database.execute('SELECT id, nonce, ciphertext, tag FROM kontak ORDER BY id');
      return rows.map(decode);
    },
    async get(id) {
      const [rows] = await database.execute('SELECT id, nonce, ciphertext, tag FROM kontak WHERE id = ?', [id]);
      if (!rows.length) throw notFound(id);
      return decode(rows[0]);
    },
    async create(contact) {
      const { nonce, ciphertext, tag } = cipher.encrypt(JSON.stringify(contact));
      const [result] = await database.execute(
        'INSERT INTO kontak (nonce, ciphertext, tag) VALUES (?, ?, ?)', [nonce, ciphertext, tag],
      );
      return { id: result.insertId, ...contact };
    },
    async update(id, contact) {
      const { nonce, ciphertext, tag } = cipher.encrypt(JSON.stringify(contact));
      const [result] = await database.execute(
        'UPDATE kontak SET nonce = ?, ciphertext = ?, tag = ? WHERE id = ?', [nonce, ciphertext, tag, id],
      );
      if (!result.affectedRows) throw notFound(id);
      return { id, ...contact };
    },
    async delete(id) {
      const [result] = await database.execute('DELETE FROM kontak WHERE id = ?', [id]);
      if (!result.affectedRows) throw notFound(id);
    },
  };
}

module.exports = { HttpError, parseId, parseContact, createContacts };
