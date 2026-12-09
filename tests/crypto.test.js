import assert from 'node:assert/strict';
import test from 'node:test';
import { runEvaluation } from '../src/evaluation.js';
import { generateKeys, open, pack, seal, unpack } from '../src/crypto.js';
import { decryptFile, decryptText, encryptFile, encryptText } from '../src/standalone-crypto.js';

test('evaluation checks exercise the production crypto and all pass', async () => {
  const { rows, timings } = await runEvaluation();
  assert.deepEqual(rows.filter((row) => !row[2]), []);
  assert.equal(rows.length, 7);
  assert.deepEqual(timings.map(({ kib }) => kib), [16, 256, 1024, 4096]);
});

test('package round trip preserves empty and maximum-size attachments', async () => {
  const keys = await generateKeys();
  for (const length of [0, 4 * 1024 * 1024]) {
    const source = new Uint8Array(length).fill(182);
    const payload = await pack('ID-1', '', new File([source], 'binary.bin'));
    const result = unpack(await open(await seal(payload, keys.publicKey), keys.privateKey));
    assert.deepEqual(result.attachment, source);
    assert.equal(result.filename, 'binary.bin');
  }
});

test('standalone text is copyable and only opens with the matching key and format', async () => {
  const [keys, other] = await Promise.all([generateKeys(), generateKeys()]);
  const source = '\tবাংলা\nConfidential 🗝️  ';
  const result = await encryptText(source, keys.publicKey);
  assert.match(result, /^BRV-TEXT-1\.[A-Za-z0-9+/]+=*$/);
  assert.ok(!result.includes('Confidential'));
  assert.equal(await decryptText(result, keys.privateKey), source);
  await assert.rejects(decryptText(result, other.privateKey), /Check the private key/);
  await assert.rejects(decryptText('hello', keys.privateKey), /valid Blind Review Vault encrypted text/);
  const envelope = JSON.parse(atob(result.slice('BRV-TEXT-1.'.length)));
  await assert.rejects(open(envelope, keys.privateKey), /Check the private key/);
});

test('standalone file encryption preserves the original filename and bytes', async () => {
  const keys = await generateKeys();
  const binary = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 255, 18]);
  const source = new File([binary], 'sample-image.png', { type: 'image/png' });
  const encrypted = await encryptFile(source, keys.publicKey);
  const stored = await encrypted.text();
  assert.ok(stored.startsWith('BRV-FILE-1\n'));
  assert.ok(!stored.includes(source.name));
  const result = await decryptFile(encrypted, keys.privateKey);
  assert.equal(result.name, source.name);
  assert.deepEqual(result.data, binary);
  await assert.rejects(decryptFile(new Blob(['BRV-FILE-1\n{}']), keys.privateKey));
});
