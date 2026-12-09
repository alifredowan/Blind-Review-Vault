// Secret-key (k) encryption for text and files.
//
// Pipeline (encrypt):
//   1. PBKDF2-SHA256 (310,000 rounds) stretches the key k with a random 16-byte salt and a
//      fixed application pepper into 64 bytes: a 256-bit AES key and a 256-bit "BRV layer" key.
//   2. BRV layer, part 1: the plaintext is XOR-masked with a keystream made from the layer key.
//   3. AES-256-GCM (symmetric, authenticated) encrypts the masked bytes. The format header is
//      bound as additional data, so a changed header, a wrong key, or a modified byte is rejected.
//   4. BRV layer, part 2: the ciphertext is byte-shuffled in 256-byte blocks with a keyed
//      Fisher-Yates permutation, then wrapped in the proprietary "BRVK" header.
// Decryption runs the same steps in reverse. A standard AES or PBKDF2 tool given the right key k
// cannot open the output: it does not know the pepper, the mask, the shuffle, or the header format.

import { pack, unpack, maxFile } from './crypto.js';

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });
const MAGIC = encoder.encode('BRVK');           // proprietary file signature
const VERSION = 1;
const KIND = { text: 0x54, file: 0x46 };        // 'T' and 'F'
const PEPPER = encoder.encode('Blind Review Vault · BRV layer · 2026');
const ITERATIONS = 310000;
const BLOCK = 256;
const HEADER = MAGIC.length + 2 + 16 + 12;      // magic, version, kind, salt, iv
export const TEXT_PREFIX = 'BRVK-TEXT-1.';
export const MIN_KEY = 8;
const textLimit = 16 * 1024;

function concat(...parts) {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of parts) { out.set(part, offset); offset += part.length; }
  return out;
}

function checkKey(k) {
  if (typeof k !== 'string' || [...k].length < MIN_KEY) throw new Error('Use a secret key of at least ' + MIN_KEY + ' characters.');
  if (encoder.encode(k).length > 1024) throw new Error('Keep the secret key under 1 KiB.');
}

async function deriveKeys(k, salt) {
  const base = await crypto.subtle.importKey('raw', encoder.encode(k.normalize('NFC')), 'PBKDF2', false, ['deriveBits']);
  const bits = new Uint8Array(await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: concat(salt, PEPPER), iterations: ITERATIONS }, base, 512));
  const aes = await crypto.subtle.importKey('raw', bits.slice(0, 32), { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
  const layer = bits.slice(32);
  bits.fill(0);
  return { aes, layer };
}

/** Keystream for the XOR mask: AES-CTR over zeros, keyed by the BRV layer key. */
async function maskStream(layer, iv, length) {
  const key = await crypto.subtle.importKey('raw', layer, { name: 'AES-CTR' }, false, ['encrypt']);
  const counter = new Uint8Array(16);
  counter.set(iv);
  counter[12] = 0x42; // 'B': separates the mask stream from the GCM counter space
  return new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-CTR', counter, length: 32 }, key, new Uint8Array(length)));
}

function xor(data, stream) {
  const out = new Uint8Array(data.length);
  for (let i = 0; i < data.length; i += 1) out[i] = data[i] ^ stream[i];
  return out;
}

/** Keyed Fisher-Yates permutation of 0..255, driven by HMAC-SHA256(layer key, "shuffle"). */
async function permutation(layer) {
  const key = await crypto.subtle.importKey('raw', layer, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  let pool = new Uint8Array(0);
  let counter = 0;
  async function next() {
    if (pool.length < 2) {
      const block = new Uint8Array(await crypto.subtle.sign('HMAC', key, concat(encoder.encode('shuffle'), new Uint8Array([counter++]))));
      pool = concat(pool, block);
    }
    const value = (pool[0] << 8) | pool[1];
    pool = pool.slice(2);
    return value;
  }
  const order = Array.from({ length: BLOCK }, (_, i) => i);
  for (let i = BLOCK - 1; i > 0; i -= 1) {
    const limit = 65536 - (65536 % (i + 1)); // rejection sampling: no modulo bias
    let value = await next();
    while (value >= limit) value = await next();
    const j = value % (i + 1);
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order;
}

function shuffle(data, order, inverse = false) {
  const out = new Uint8Array(data.length);
  const full = data.length - (data.length % BLOCK);
  for (let start = 0; start < full; start += BLOCK) {
    for (let i = 0; i < BLOCK; i += 1) {
      if (inverse) out[start + i] = data[start + order[i]];
      else out[start + order[i]] = data[start + i];
    }
  }
  // The last partial block is reversed, so every byte moves.
  for (let i = full; i < data.length; i += 1) out[i] = data[data.length - 1 - (i - full)];
  return out;
}

async function sealBytes(payload, k, kind) {
  checkKey(k);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const header = concat(MAGIC, new Uint8Array([VERSION, kind]), salt, iv);
  const { aes, layer } = await deriveKeys(k, salt);
  const masked = xor(payload, await maskStream(layer, iv, payload.length));
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: header }, aes, masked));
  return concat(header, shuffle(sealed, await permutation(layer)));
}

async function openBytes(data, k, kind) {
  checkKey(k);
  const looksRight = data.length > HEADER + 16 && MAGIC.every((byte, i) => data[i] === byte) &&
    data[4] === VERSION && data[5] === kind;
  if (!looksRight) {
    throw new Error(kind === KIND.text ? 'Paste a complete BRVK-TEXT-1 value made in this workspace.'
      : 'Select a .brvk file made in this workspace.');
  }
  const header = data.slice(0, HEADER);
  const salt = header.slice(6, 22);
  const iv = header.slice(22, 34);
  const { aes, layer } = await deriveKeys(k, salt);
  const sealed = shuffle(data.slice(HEADER), await permutation(layer), true);
  let masked;
  try {
    masked = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv, additionalData: header }, aes, sealed));
  } catch {
    throw new Error('Wrong secret key, or the data was changed. Nothing was decrypted.');
  }
  return xor(masked, await maskStream(layer, iv, masked.length));
}

function toBase64(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 32768) binary += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return btoa(binary);
}

function fromBase64(value) {
  try { return Uint8Array.from(atob(value), (c) => c.charCodeAt(0)); }
  catch { throw new Error('Paste a complete BRVK-TEXT-1 value made in this workspace.'); }
}

export async function encryptTextWithKey(text, k) {
  const payload = encoder.encode(text);
  if (payload.length === 0 || payload.length > textLimit) throw new Error('Enter between 1 byte and 16 KiB of text.');
  return TEXT_PREFIX + toBase64(await sealBytes(payload, k, KIND.text));
}

export async function decryptTextWithKey(value, k) {
  const trimmed = value.trim();
  if (!trimmed.startsWith(TEXT_PREFIX) || trimmed.length > 64 * 1024) {
    throw new Error('Paste a complete BRVK-TEXT-1 value made in this workspace.');
  }
  const bytes = await openBytes(fromBase64(trimmed.slice(TEXT_PREFIX.length)), k, KIND.text);
  return decoder.decode(bytes);
}

export async function encryptFileWithKey(file, k) {
  if (!file || file.size > maxFile) throw new Error('Select a file up to 4 MiB.');
  const sealed = await sealBytes(await pack('FILE', '', file), k, KIND.file);
  return new Blob([sealed], { type: 'application/octet-stream' });
}

export async function decryptFileWithKey(file, k) {
  if (!file || file.size > maxFile + 200000) throw new Error('Select a .brvk file made in this workspace.');
  const payload = unpack(await openBytes(new Uint8Array(await file.arrayBuffer()), k, KIND.file));
  if (payload.id !== 'FILE' || payload.filename === null || payload.message !== '') {
    throw new Error('The encrypted file contents are invalid.');
  }
  return { name: payload.filename, data: payload.attachment };
}
