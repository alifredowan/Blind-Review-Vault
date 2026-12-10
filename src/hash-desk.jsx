import { useState } from 'react';
import { Clipboard, Hash } from 'lucide-react';
import { maxFile } from './crypto.js';
import { FilePicker } from './files.jsx';

const toHex = (buffer) => Array.from(new Uint8Array(buffer), (byte) => byte.toString(16).padStart(2, '0')).join('');

/** Part II hashing feature: SHA-256 or SHA-512 fingerprint of text or a file, with a compare box. */
export function HashDesk() {
  const [text, setText] = useState('');
  const [file, setFile] = useState();
  const [expected, setExpected] = useState('');
  const [digest, setDigest] = useState('');
  const [algorithm, setAlgorithm] = useState('SHA-256');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const hexLength = algorithm === 'SHA-512' ? 128 : 64;

  async function run(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      if (!globalThis.crypto?.subtle) throw new Error('Open this page on localhost or HTTPS to use hashing.');
      if (file?.size > maxFile) throw new Error('Select a file of 4 MiB or smaller.');
      const bytes = file ? await file.arrayBuffer() : new TextEncoder().encode(text);
      setDigest(toHex(await crypto.subtle.digest(algorithm, bytes)));
    } catch (failure) { setError(failure.message); }
    finally { setBusy(false); }
  }

  return <div className="columns">
    <form className="card" onSubmit={run}>
      <h2 className="card-title"><Hash size={20} aria-hidden="true" /> Fingerprint input</h2>
      {error && <p className="notice error" role="alert">{error}</p>}
      <label>Text<textarea value={text} disabled={!!file} rows={5} onChange={(event) => { setText(event.target.value); setDigest(''); }} /></label>
      <FilePicker file={file} label="Choose a file to hash" onChange={(next) => { setFile(next); setDigest(''); }} />
      <div className="crypto-choice" role="group" aria-label="Hash algorithm">
        {['SHA-256', 'SHA-512'].map((name) => <button type="button" key={name} aria-pressed={algorithm === name}
          onClick={() => { setAlgorithm(name); setDigest(''); }}>{name}</button>)}
      </div>
      <button className="primary" disabled={busy}><Hash size={17} /> Generate {algorithm}</button>
    </form>
    <section className="card">
      <h2 className="card-title"><Clipboard size={20} aria-hidden="true" /> Compare fingerprints</h2>
      <output className="digest mono" aria-live="polite">{digest || 'Generated digest appears here.'}</output>
      <label>Reference {algorithm} (optional)<input className="mono" value={expected} maxLength={hexLength}
        onChange={(event) => setExpected(event.target.value.trim())} placeholder={'Paste ' + hexLength + ' hexadecimal characters'} /></label>
      {digest && expected && <p role="status">{!new RegExp('^[a-f\\d]{' + hexLength + '}$', 'i').test(expected) ? 'Enter all ' + hexLength + ' hexadecimal characters.' :
        digest === expected.toLowerCase() ? 'Match · fingerprints are identical.' : 'Mismatch · fingerprints differ.'}</p>}
      <p className="caption">A hash is one-way: the same input always gives the same fingerprint, and changing one byte changes it completely. The vault stores passwords with bcrypt, a slow salted hash, for the same reason.</p>
    </section>
  </div>;
}
