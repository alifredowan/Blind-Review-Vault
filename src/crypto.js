const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });
const rsa = { name: 'RSA-OAEP', hash: 'SHA-256' };
const context = encoder.encode('Blind Review Vault v1');
export const maxFile = 4 * 1024 * 1024;
export const maxPackage = 6 * 1024 * 1024;

function base64(bytes) {
  const data = new Uint8Array(bytes);
  if (data.toBase64) return data.toBase64();
  const chunks = [];
  for (let offset = 0; offset < data.length; offset += 16384) {
    chunks.push(String.fromCharCode(...data.subarray(offset, offset + 16384)));
  }
  return btoa(chunks.join(''));
}

function bytes(value) {
  if (Uint8Array.fromBase64) return Uint8Array.fromBase64(value, { lastChunkHandling: 'strict' });
  const data = Uint8Array.from(atob(value), (character) => character.charCodeAt(0));
  if (base64(data) !== value) throw new Error('Invalid Base64.');
  return data;
}

export async function generateKeys() {
  const keys = await crypto.subtle.generateKey({
    ...rsa, modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]),
  }, true, ['wrapKey', 'unwrapKey']);
  return {
    publicKey: base64(await crypto.subtle.exportKey('spki', keys.publicKey)),
    privateKey: base64(await crypto.subtle.exportKey('pkcs8', keys.privateKey)),
  };
}

export async function seal(payload, publicKey, additionalData = context) {
  const recipient = await crypto.subtle.importKey('spki', bytes(publicKey.trim()), rsa, false, ['wrapKey']);
  if (recipient.algorithm.modulusLength !== 2048) throw new Error('Use a 2048-bit vault public key.');
  const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt']);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const [wrapped, ciphertext] = await Promise.all([
    crypto.subtle.wrapKey('raw', key, recipient, rsa),
    crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData }, key, payload),
  ]);
  return { version: 1, iv: base64(iv), wrapped: base64(wrapped), ciphertext: base64(ciphertext) };
}

export async function open(envelope, privateKey, additionalData = context) {
  if (envelope?.version !== 1 || typeof envelope.ciphertext !== 'string' ||
      envelope.ciphertext.length > maxPackage || typeof envelope.iv !== 'string' ||
      envelope.iv.length !== 16 || typeof envelope.wrapped !== 'string' || envelope.wrapped.length !== 344) {
    throw new Error('Select a valid version 1 vault package.');
  }
  try {
    const recipient = await crypto.subtle.importKey('pkcs8', bytes(privateKey.trim()), rsa, false, ['unwrapKey']);
    const key = await crypto.subtle.unwrapKey('raw', bytes(envelope.wrapped), recipient, rsa,
      { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
    return new Uint8Array(await crypto.subtle.decrypt({
      name: 'AES-GCM', iv: bytes(envelope.iv), additionalData,
    }, key, bytes(envelope.ciphertext)));
  } catch {
    throw new Error('Could not open this package. Check the private key and package integrity.');
  }
}

export async function pack(id, message, file) {
  if (!/^[a-z0-9-]{1,32}$/i.test(id)) throw new Error('Use 1–32 letters, digits, or hyphens for the submission ID.');
  if (encoder.encode(message).length > 16384) throw new Error('Keep the written response under 16 KiB.');
  if (!message.trim() && !file) throw new Error('Add a written response or an attachment.');
  if (file?.size > maxFile) throw new Error('Attachments must be 4 MiB or smaller.');
  const metadata = encoder.encode(JSON.stringify({ id, message, filename: file?.name ?? null }));
  const result = new Uint8Array(4 + metadata.length + (file?.size ?? 0));
  new DataView(result.buffer).setUint32(0, metadata.length);
  result.set(metadata, 4);
  if (file) result.set(new Uint8Array(await file.arrayBuffer()), 4 + metadata.length);
  return result;
}

export function unpack(payload) {
  if (payload.length < 4) throw new Error('The submission contents are invalid.');
  const end = 4 + new DataView(payload.buffer, payload.byteOffset).getUint32(0);
  if (end > payload.length || end > 100000) throw new Error('The submission metadata is invalid.');
  const { id, message, filename } = JSON.parse(decoder.decode(payload.subarray(4, end)));
  if (typeof id !== 'string' || !/^[a-z0-9-]{1,32}$/i.test(id) ||
      typeof message !== 'string' || (filename !== null && typeof filename !== 'string') ||
      payload.length - end > maxFile || (filename === null && payload.length !== end)) {
    throw new Error('The submission metadata is invalid.');
  }
  return { id, message, filename, attachment: payload.subarray(end) };
}

export async function sha256(value) {
  const data = typeof value === 'string' ? encoder.encode(value) : value;
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function tamper(envelope) {
  const ciphertext = bytes(envelope.ciphertext);
  ciphertext[0] ^= 1;
  return { ...envelope, ciphertext: base64(ciphertext) };
}
