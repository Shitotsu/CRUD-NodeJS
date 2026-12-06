const mysql = require('mysql2/promise');
const { loadConfig } = require('./config');
const { createCipher } = require('./stream-xor');
const { createContacts } = require('./contacts');
const { createApp } = require('./app');

async function main() {
  const config = loadConfig();
  const cipher = createCipher(config.key);
  const database = mysql.createPool(config.database);
  try {
    await database.execute('SELECT id FROM kontak LIMIT 0');
    const server = createApp(createContacts(database, cipher));
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(config.port, resolve);
    });
    console.log(`API berjalan di http://localhost:${config.port}/api/kontak`);
    let stopping = false;
    const stop = () => {
      if (stopping) return;
      stopping = true;
      const timeout = setTimeout(() => process.exit(1), 10_000);
      timeout.unref();
      server.close(async () => {
        try { await database.end(); }
        catch (error) { console.error(error.message); process.exitCode = 1; }
        finally { clearTimeout(timeout); }
      });
    };
    process.once('SIGINT', stop);
    process.once('SIGTERM', stop);
  } catch (error) {
    await database.end();
    throw error;
  }
}

main().catch((error) => {
  console.error(`Gagal menjalankan API: ${error.message}`);
  process.exitCode = 1;
});
