import { generateKeys, open, pack, seal, sha256, tamper, unpack } from './crypto.js';

async function rejects(action) {
  try { await action(); return false; } catch { return true; }
}

const median = (values) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];

export async function runEvaluation() {
  const [panel, other] = await Promise.all([generateKeys(), generateKeys()]);
  const binary = new Uint8Array([0, 255, 0, 64, 192]);
  const message = 'Review draft · বাংলা · café';
  const payload = await pack('BR-204', message, new File([binary], 'sample.bin'));
  const correct = await seal(payload, panel.publicKey);
  const wrong = await seal(payload, other.publicKey);
  const altered = tamper(correct);
  const recovered = unpack(await open(correct, panel.privateKey));
  const rows = [
    ['Unicode response', 'Exact text recovered', recovered.message === message && recovered.id === 'BR-204'],
    ['Binary attachment', 'Exact bytes recovered', recovered.attachment.length === binary.length &&
      binary.every((value, index) => value === recovered.attachment[index])],
    ['Different panel', 'Decryption rejected', await rejects(() => open(wrong, panel.privateKey))],
    ['Altered ciphertext', 'Decryption rejected', await rejects(() => open(altered, panel.privateKey))],
    ['Malformed envelope', 'Package rejected', await rejects(() => open({ version: 2 }, panel.privateKey))],
    ['SHA-256 known vector', 'Matches expected digest', await sha256('abc') ===
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'],
    ['Changed text', 'Fingerprints differ', await sha256('abc') !== await sha256('abd')],
  ];
  const timings = [];
  for (const kib of [16, 256, 1024, 4096]) {
    const sample = new Uint8Array(kib * 1024).fill(0xa5);
    const seals = [];
    const opens = [];
    const warm = await seal(sample, panel.publicKey);
    await open(warm, panel.privateKey);
    for (let trial = 0; trial < 5; trial++) {
      const start = performance.now();
      const envelope = await seal(sample, panel.publicKey);
      const sealed = performance.now();
      await open(envelope, panel.privateKey);
      seals.push(sealed - start);
      opens.push(performance.now() - sealed);
    }
    timings.push({ kib, sealMs: median(seals), openMs: median(opens) });
  }
  return { rows, timings, cases: { correct, wrong, altered }, privateKey: panel.privateKey,
    environment: navigator.userAgent, measuredAt: new Date().toISOString() };
}
