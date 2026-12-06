const { createHmac, randomBytes, timingSafeEqual } = require('node:crypto');

function hmac(key, ...parts) {
  const mac = createHmac('sha256', key);
  for (const part of parts) mac.update(part);
  return mac.digest();
}

function streamXor(input, key, nonce) {
  const output = Buffer.alloc(input.length);
  const counter = Buffer.alloc(4);
  const blockSize = 32;

  for (let offset = 0; offset < input.length; offset += blockSize) {
    counter.writeUInt32BE(offset / blockSize);
    const keystream = hmac(key, nonce, counter);
    const length = Math.min(blockSize, input.length - offset);
    for (let index = 0; index < length; index++) {
      output[offset + index] = input[offset + index] ^ keystream[index];
    }
  }

  return output;
}

function createCipher(hexKey) {
  if (!hexKey || !/^[0-9a-f]{64}$/i.test(hexKey)) {
    throw new Error('XOR_KEY harus berisi tepat 64 karakter heksadesimal.');
  }

  const masterKey = Buffer.from(hexKey, 'hex');
  const streamKey = hmac(masterKey, 'crud-stream-xor:v1:stream');
  const authKey = hmac(masterKey, 'crud-stream-xor:v1:auth');

  return {
    encrypt(plaintext) {
      const nonce = randomBytes(16);
      const ciphertext = streamXor(Buffer.from(plaintext, 'utf8'), streamKey, nonce);
      const tag = hmac(authKey, nonce, ciphertext);
      return { nonce, ciphertext, tag };
    },
    decrypt({ nonce, ciphertext, tag }) {
      const expectedTag = hmac(authKey, nonce, ciphertext);
      if (tag.length !== expectedTag.length || !timingSafeEqual(tag, expectedTag)) {
        throw new Error('Verifikasi data gagal. Periksa XOR_KEY atau integritas data.');
      }
      return streamXor(ciphertext, streamKey, nonce).toString('utf8');
    },
  };
}

module.exports = { createCipher };
