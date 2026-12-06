const { createServer } = require('node:http');
const { HttpError, parseId, parseContact } = require('./contacts');

async function readJson(request) {
  if (request.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    request.resume();
    throw new HttpError(415, 'Gunakan Content-Type: application/json.');
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size <= 16_384) chunks.push(chunk);
    else {
      request.resume();
      throw new HttpError(413, 'Body maksimal 16 KB.');
    }
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new HttpError(400, 'Body harus berisi JSON yang valid.');
  }
}

function createApp(contacts, { logger = console } = {}) {
  return createServer(async (request, response) => {
    const send = (status, body, headers = {}) => {
      response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', ...headers });
      response.end(JSON.stringify(body));
    };
    try {
      const path = new URL(request.url, 'http://localhost').pathname;
      const match = /^\/api\/kontak(?:\/([^/]+))?\/?$/.exec(path);
      if (!match) throw new HttpError(404, 'Endpoint tidak ditemukan.');
      const id = match[1] === undefined ? undefined : parseId(match[1]);
      const allowed = id === undefined ? ['GET', 'POST'] : ['GET', 'PUT', 'DELETE'];
      if (!allowed.includes(request.method)) {
        request.resume();
        return send(405, { message: 'Metode HTTP tidak didukung.' }, { Allow: allowed.join(', ') });
      }
      switch (request.method) {
        case 'GET':
          return send(200, { data: id === undefined ? await contacts.list() : await contacts.get(id) });
        case 'POST': {
          const contact = await contacts.create(parseContact(await readJson(request)));
          return send(201, { data: contact }, { Location: `/api/kontak/${contact.id}` });
        }
        case 'PUT':
          return send(200, { data: await contacts.update(id, parseContact(await readJson(request))) });
        case 'DELETE':
          await contacts.delete(id);
          return send(200, { message: `Kontak ID ${id} dihapus.` });
      }
    } catch (error) {
      request.resume();
      if (!(error instanceof HttpError)) logger.error(error);
      send(error instanceof HttpError ? error.status : 500, {
        message: error instanceof HttpError ? error.message : 'Terjadi kesalahan pada server.',
      });
    }
  });
}

module.exports = { createApp };
