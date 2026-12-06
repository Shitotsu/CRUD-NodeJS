const { resolve } = require('node:path');

function loadConfig() {
  try { process.loadEnvFile(resolve(__dirname, '../.env')); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  function port(value, name) {
    const result = Number(value);
    if (!Number.isInteger(result) || result < 1 || result > 65535) {
      throw new Error(`${name} harus berupa bilangan bulat antara 1 dan 65535.`);
    }
    return result;
  }
  if (!process.env.DB_USER) throw new Error('Isi DB_USER di berkas .env.');
  const host = process.env.DB_HOST || '127.0.0.1';
  return {
    port: port(process.env.PORT ?? 3000, 'PORT'),
    key: process.env.XOR_KEY,
    database: {
      host,
      port: port(process.env.DB_PORT ?? 3306, 'DB_PORT'),
      user: process.env.DB_USER,
      password: process.env.DB_PASSWORD,
      database: process.env.DB_NAME || 'crud_stream_xor',
      allowPublicKeyRetrieval: ['127.0.0.1', '::1'].includes(host),
      connectionLimit: 10,
    },
  };
}

module.exports = { loadConfig };
