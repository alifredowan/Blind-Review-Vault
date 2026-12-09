import assert from 'node:assert/strict';
import test from 'node:test';
import {
  decryptFileWithKey, decryptTextWithKey, encryptFileWithKey, encryptTextWithKey, TEXT_PREFIX,
} from '../src/secret-crypto.js';

const k = 'correct horse 42!';

test('text round-trips only with the right key k', async () => {
  const secret = 'Exam answers: 42 ✓ — বাংলা text too';
  const sealed = await encryptTextWithKey(secret, k);
  assert.ok(sealed.startsWith(TEXT_PREFIX));
  assert.ok(!sealed.includes('Exam'));
  assert.equal(await decryptTextWithKey(sealed, k), secret);
  await assert.rejects(decryptTextWithKey(sealed, 'correct horse 43!'), /Wrong secret key/);
});

test('same text and key give different ciphertext each time (random salt and IV)', async () => {
  assert.notEqual(await encryptTextWithKey('hello world', k), await encryptTextWithKey('hello world', k));
});

test('binary files of any format round-trip byte for byte', async () => {
  const bytes = new Uint8Array(300000);
  for (let i = 0; i < bytes.length; i += 1) bytes[i] = (i * 7919) % 256;
  bytes.set([0x89, 0x50, 0x4e, 0x47], 0); // PNG signature
  const file = new File([bytes], 'photo.png', { type: 'image/png' });
  const sealed = await encryptFileWithKey(file, k);
  const raw = new Uint8Array(await sealed.arrayBuffer());
  assert.equal(new TextDecoder().decode(raw.slice(0, 4)), 'BRVK');
  assert.notDeepEqual(raw.slice(34, 38), bytes.slice(0, 4));
  const opened = await decryptFileWithKey(new File([raw], 'photo.png.brvk'), k);
  assert.equal(opened.name, 'photo.png');
  assert.deepEqual(new Uint8Array(opened.data), bytes);
  await assert.rejects(decryptFileWithKey(new File([raw], 'x.brvk'), 'wrong key!!'), /Wrong secret key/);
});

test('a changed byte is detected', async () => {
  const sealed = new Uint8Array(await (await encryptFileWithKey(new File(['abc'], 'a.txt'), k)).arrayBuffer());
  sealed[sealed.length - 5] ^= 1;
  await assert.rejects(decryptFileWithKey(new File([sealed], 'a.brvk'), k), /Wrong secret key/);
});

test('standard AES-GCM + PBKDF2 with the right key k cannot open it (custom BRV layer)', async () => {
  const sealed = new Uint8Array(await (await encryptFileWithKey(new File(['top secret'], 's.txt'), k)).arrayBuffer());
  const salt = sealed.slice(6, 22);
  const iv = sealed.slice(22, 34);
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(k), 'PBKDF2', false, ['deriveKey']);
  for (const iterations of [100000, 310000, 600000]) {
    const aes = await crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, base,
      { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
    await assert.rejects(crypto.subtle.decrypt({ name: 'AES-GCM', iv }, aes, sealed.slice(34)));
    await assert.rejects(crypto.subtle.decrypt({ name: 'AES-GCM', iv, additionalData: sealed.slice(0, 34) }, aes, sealed.slice(34)));
  }
});

test('short keys are refused', async () => {
  await assert.rejects(encryptTextWithKey('hello', 'short'), /at least 8/);
});
