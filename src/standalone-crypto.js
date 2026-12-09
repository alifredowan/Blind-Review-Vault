import { maxFile, maxPackage, open, pack, seal, unpack } from './crypto.js';

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });
const textPrefix = 'BRV-TEXT-1.';
const filePrefix = 'BRV-FILE-1\n';
const textContext = encoder.encode('Blind Review Vault standalone text v1');
const fileContext = encoder.encode('Blind Review Vault standalone file v1');
const textLimit = 16 * 1024;

function parseEnvelope(value, prefix, limit, label, decode = (value) => value) {
  if (value.length > limit || !value.startsWith(prefix)) {
    throw new Error('Select a valid Blind Review Vault ' + label + '.');
  }

  try {
    return JSON.parse(decode(value.slice(prefix.length)));
  } catch {
    throw new Error('Select a valid Blind Review Vault ' + label + '.');
  }
}

export async function encryptText(text, publicKey) {
  const payload = encoder.encode(text);
  if (payload.length === 0 || payload.length > textLimit) {
    throw new Error('Enter between 1 byte and 16 KiB of text.');
  }
  const envelope = await seal(payload, publicKey, textContext);
  return textPrefix + btoa(JSON.stringify(envelope));
}

export async function decryptText(text, privateKey) {
  const envelope = parseEnvelope(text.trim(), textPrefix, 32 * 1024, 'encrypted text', atob);
  return decoder.decode(await open(envelope, privateKey, textContext));
}

export async function encryptFile(file, publicKey) {
  if (!file || file.size > maxFile) throw new Error('Select a file up to 4 MiB.');
  const payload = await pack('FILE', '', file);
  return new Blob([filePrefix, JSON.stringify(await seal(payload, publicKey, fileContext))], {
    type: 'application/octet-stream',
  });
}

export async function decryptFile(file, privateKey) {
  if (!file || file.size > maxPackage + 2048) throw new Error('Select a valid Blind Review Vault encrypted file.');
  const envelope = parseEnvelope(await file.text(), filePrefix, maxPackage + 2048, 'encrypted file');
  const payload = unpack(await open(envelope, privateKey, fileContext));
  if (payload.id !== 'FILE' || payload.filename === null || payload.message !== '') {
    throw new Error('The encrypted file contents are invalid.');
  }
  return { name: payload.filename, data: payload.attachment };
}
