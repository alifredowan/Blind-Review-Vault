import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Archive, ArrowDownToLine, ArrowRight, Check, ChevronRight, Clipboard, FileText, FlaskConical, Hash, LayoutDashboard, KeyRound, LockKeyhole, LockKeyholeOpen, ScanEye, ShieldCheck } from 'lucide-react';
import { generateKeys, maxFile, maxPackage, open, pack, seal, sha256, unpack } from './crypto.js';
import { runEvaluation } from './evaluation.js';
import { AuthGate } from './auth.jsx';
import { Dashboard } from './dashboard.jsx';
import { CryptoDesk } from './crypto-desk.jsx';
import { IdleTimeout } from './idle.jsx';
import { download, FilePicker } from './files.jsx';
import './style.css';

const views = [
  ['Student Desk', FileText], ['Reviewer Desk', ScanEye],
  ['Hash Desk', Hash], ['Evaluation Lab', FlaskConical], ['Dashboard', LayoutDashboard], ['Encrypt & Decrypt', LockKeyholeOpen],
];

async function request(path, options) {
  let response;
  try {
    response = await fetch('/api/packages' + path, {
      ...options, headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...options?.headers },
    });
  } catch {
    throw new Error('The Laravel vault could not be reached. You can still download the package.');
  }
  if (response.status === 401 || response.status === 419) throw new Error('Your account session expired. Sign in again.', { cause: 'session-expired' });
  if (response.status === 404) throw new Error('No package matches that receipt.');
  if (!response.ok) throw new Error('The Laravel vault could not complete this request. Check its connection and try again.');
  try { return await response.json(); } catch { throw new Error('The vault returned an unexpected response.'); }
}

function CardTitle({ icon: Icon, children }) {
  return <h2 className="card-title"><Icon size={20} aria-hidden="true" /> {children}</h2>;
}

function App({ user, csrfToken, logout, onExpired }) {
  const [view, setView] = useState(4);
  const [dashboardSection, setDashboardSection] = useState('overview');
  const [keys, setKeys] = useState(null);
  const [publicKey, setPublicKey] = useState('');
  const [privateKey, setPrivateKey] = useState('');
  const [id, setId] = useState('');
  const [message, setMessage] = useState('');
  const [attachment, setAttachment] = useState();
  const [envelope, setEnvelope] = useState(null);
  const [source, setSource] = useState(null);
  const [sourceLabel, setSourceLabel] = useState('');
  const [receipt, setReceipt] = useState('');
  const [saved, setSaved] = useState('');
  const [opened, setOpened] = useState(null);
  const [hashText, setHashText] = useState('');
  const [hashFile, setHashFile] = useState();
  const [expected, setExpected] = useState('');
  const [digest, setDigest] = useState('');
  const [hashAlg, setHashAlg] = useState('SHA-256');
  const hexLength = hashAlg === 'SHA-512' ? 128 : 64;
  const [evaluation, setEvaluation] = useState(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState(null);
  const workspace = useRef(null);
  const previousView = useRef(view);

  useEffect(() => {
    if (previousView.current === view) return;
    previousView.current = view;
    workspace.current?.querySelector('h1')?.focus();
  }, [view]);

  function navigate(next) { setView(next); setStatus(null); if (next === 4) setDashboardSection('overview'); }

  async function task(action) {
    setBusy(true);
    setStatus(null);
    try {
      if (!globalThis.crypto?.subtle) throw new Error('Open this workspace on localhost or HTTPS to enable encryption.');
      const notice = await action();
      if (notice) setStatus({ notice });
    } catch (error) {
      if (error.cause === 'session-expired') void onExpired();
      setStatus({ notice: error.message || 'Something went wrong.', failed: true });
    } finally { setBusy(false); }
  }

  function useSource(packageData, label, key) {
    setSource(packageData);
    setSourceLabel(label);
    setOpened(null);
    if (key !== undefined) setPrivateKey(key);
    navigate(1);
  }

  function newKeys() {
    return task(async () => {
      const pair = await generateKeys();
      setKeys(pair);
      setPublicKey(pair.publicKey);
      setPrivateKey(pair.privateKey);
      setOpened(null);
      return 'Panel keys are ready. Download the private key before refreshing.';
    });
  }

  function sample() {
    task(async () => {
      const pair = keys ?? await generateKeys();
      setKeys(pair);
      setPublicKey(pair.publicKey);
      setPrivateKey(pair.privateKey);
      setId('BR-204');
      setMessage('This proposal studies how campus lighting affects perceived safety after dark.');
      setAttachment(new File(['Observation window,Responses\n18:00–19:00,24\n'], 'field-notes.csv'));
      return 'Sample draft loaded. Seal it to begin the handoff.';
    });
  }

  const descriptions = [
    'Prepare an anonymous submission and seal it for your review panel.',
    'Open a sealed submission locally with the matching panel key.',
    'Generate a SHA-256 or SHA-512 fingerprint for text or a file, then compare it with a reference.',
    'Verify cryptographic behavior with controlled scenarios and repeatable measurements.',
    'Review account activity and manage sign-in protection.',
    'Encrypt and decrypt text or files locally with a secret key k or an RSA key pair.',
  ];

  return <div className="shell">
    <a className="skip-link" href="#vault-workspace">Skip to workspace</a>
    <IdleTimeout onTimeout={() => logout().catch(() => onExpired())} />
    <aside className="sidebar">
      <div className="brand"><div className="brand-icon"><Archive size={22} /></div><div>Blind Review<br /><strong>Vault</strong></div></div>
      <nav aria-label="Vault sections">
        {[4, 0, 1, 5, 2, 3].map((index) => { const [name, Icon] = views[index]; return <button key={name} type="button" disabled={busy}
          aria-current={index === view ? 'page' : undefined} onClick={() => navigate(index)}>
          <Icon size={19} aria-hidden="true" /> <span>{name}</span>{index === view && <ChevronRight size={15} aria-hidden="true" />}
        </button>; })}
      </nav>
      <div className="sidebar-foot"><ShieldCheck size={19} /> Browser-side encryption</div>
    </aside>
    <main>
      <header className="top"><span>REVIEW WORKSPACE</span><div className="account"><span className="protocol"><LockKeyhole size={14} /> RSA-OAEP · AES-GCM</span><span className="top-avatar" aria-hidden="true">{user.name.trim().slice(0, 1).toUpperCase()}</span><span className="account-name">{user.name}</span><button disabled={busy} onClick={() => task(logout)}>Sign out</button></div></header>
      <div id="vault-workspace" ref={workspace} tabIndex={-1} className={view === 4 ? "workspace workspace-dashboard" : "workspace"}>
        {view !== 4 && <section className="hero">
          <div><h1 tabIndex={-1}>{views[view][0]}</h1><p>{descriptions[view]}</p></div>
          {view === 0 && <button className="light" disabled={busy} onClick={sample}><FileText size={17} /> Load sample</button>}
          {view === 3 && <button className="light" disabled={busy} onClick={() => task(async () => {
            setEvaluation(await runEvaluation());
            return 'Evaluation finished.';
          })}><FlaskConical size={17} /> {busy ? 'Running…' : 'Run evaluation'}</button>}
        </section>}
        {status && <div className={'notice ' + (status.failed ? 'error' : '')} role={status.failed ? 'alert' : 'status'}>{status.notice}</div>}
        {view < 2 && <ol className="flow" aria-label="Submission workflow">
          <li className={view === 0 ? 'active' : ''}><FileText size={19} /><span>Student draft</span></li>
          <li className={envelope || source ? 'active' : ''}><LockKeyhole size={19} /><span>Sealed package</span></li>
          <li className={view === 1 ? 'active' : ''}><KeyRound size={19} /><span>Panel access</span></li>
        </ol>}
        {view === 0 && <div className="columns">
          <form className="card" onSubmit={(event) => {
            event.preventDefault();
            task(async () => {
              const payload = await pack(id.trim(), message, attachment);
              if (!publicKey.trim()) throw new Error('Generate or paste a panel public key first.');
              setEnvelope(await seal(payload, publicKey));
              setSaved('');
              return 'Submission sealed. Download it, store it, or open it in the reviewer desk.';
            });
          }}>
            <CardTitle icon={FileText}>Submission draft</CardTitle>
            <label>Submission ID<input value={id} placeholder="BR-204" maxLength={32} required onChange={(event) => setId(event.target.value)} /></label>
            <label>Written response<textarea value={message} rows={5} maxLength={16384} placeholder="Enter a response without identifying details…" onChange={(event) => setMessage(event.target.value)} /></label>
            <FilePicker file={attachment} onChange={setAttachment} label="Add an attachment" />
            <p className="caption">Optional · Up to 4 MiB · Remove identifying details from the file before submission.</p>
            <button className="primary" disabled={busy}><LockKeyhole size={17} /> Seal submission</button>
          </form>
          <div className="stack">
            <section className="card">
              <CardTitle icon={KeyRound}>Panel public key</CardTitle>
              <p className="muted">Paste the panel’s trusted public key, or generate a pair for the demo.</p>
              <textarea aria-label="Panel public key" className="mono" rows={3} value={publicKey} onChange={(event) => setPublicKey(event.target.value)} placeholder="Paste public key" />
              <div className="actions">
                <button disabled={busy} onClick={newKeys}>Generate demo keys</button>
                {publicKey && <button onClick={() => download('panel-public.txt', publicKey)}>Download public</button>}
              </div>
            </section>
            <section className="card">
              <CardTitle icon={Archive}>Sealed package</CardTitle>
              {!envelope ? <p className="muted">Your package will appear here after sealing.</p> : <>
                <p className="muted">Ready to hand off. The ID, response, and attachment are encrypted.</p>
                <div className="actions">
                  <button onClick={() => download('submission.brv', JSON.stringify(envelope), 'application/json')}><ArrowDownToLine size={16} /> Download</button>
                  <button disabled={busy} onClick={() => useSource(envelope, 'Latest sealed submission')}>Reviewer desk <ArrowRight size={16} /></button>
                  <button disabled={busy || !!saved} onClick={() => task(async () => {
                    const result = await request('', { method: 'POST', headers: { 'X-CSRF-TOKEN': csrfToken }, body: JSON.stringify(envelope) });
                    setSaved(result.receipt);
                    return 'Encrypted package stored in PostgreSQL.';
                  })}>Store in vault</button>
                </div>
                {saved && <label>Private retrieval receipt<input readOnly value={saved} onFocus={(event) => event.target.select()} /></label>}
              </>}
            </section>
          </div>
        </div>}
        {view === 1 && <div className="columns">
          <section className="card">
            <CardTitle icon={KeyRound}>Unlock submission</CardTitle>
            <FilePicker label="Load a .brv package" accept=".brv,application/json" onChange={(file) => {
              if (!file) return;
              task(async () => {
                if (file.size > maxPackage + 2048) throw new Error('This package exceeds the size limit.');
                useSource(JSON.parse(await file.text()), file.name);
              });
            }} />
            <label>Or retrieve by receipt<input className="mono" value={receipt} maxLength={43} onChange={(event) => setReceipt(event.target.value)} placeholder="Paste the private retrieval receipt" /></label>
            <button disabled={busy || !receipt.trim()} onClick={() => task(async () => {
              const result = await request('', { headers: { Authorization: 'Bearer ' + receipt.trim() } });
              useSource(result, 'Retrieved from PostgreSQL');
            })}>Retrieve package</button>
            <p className="caption">{sourceLabel || 'No package selected'}</p>
            <label>Panel private key<textarea className="mono" value={privateKey} onChange={(event) => { setPrivateKey(event.target.value); setOpened(null); }} rows={3} placeholder="Paste the matching private key" /></label>
            <div className="actions">
              <button className="primary" disabled={busy || !source || !privateKey.trim()} onClick={() => task(async () => {
                setOpened(null);
                setOpened(unpack(await open(source, privateKey)));
                return 'Submission authenticated and opened.';
              })}><LockKeyhole size={17} /> Open submission</button>
              {keys && <button onClick={() => download('panel-private.txt', keys.privateKey)}><ArrowDownToLine size={16} /> Download generated private key</button>}
            </div>
          </section>
          <section className="card">
            <CardTitle icon={ScanEye}>Blind review</CardTitle>
            {opened ? <><p className="eyebrow">SUBMISSION {opened.id}</p><p className="response">{opened.message || 'No written response.'}</p>
              {opened.filename !== null && <button onClick={() => download(opened.filename, opened.attachment)}><ArrowDownToLine size={16} /> {opened.filename}</button>}</>
              : <div className="empty"><LockKeyhole size={29} /><p>Open a package to see the submission.</p></div>}
          </section>
        </div>}
        {view === 2 && <div className="columns">
          <form className="card" onSubmit={(event) => {
            event.preventDefault();
            task(async () => {
              if (hashFile?.size > maxFile) throw new Error('Select a file of 4 MiB or smaller.');
              const input = hashFile ? await hashFile.arrayBuffer() : hashText;
              if (hashAlg === 'SHA-256') { setDigest(await sha256(input)); return; }
              const bytes = typeof input === 'string' ? new TextEncoder().encode(input) : input;
              const value = new Uint8Array(await crypto.subtle.digest(hashAlg, bytes));
              setDigest(Array.from(value, (byte) => byte.toString(16).padStart(2, '0')).join(''));
            });
          }}>
            <CardTitle icon={Hash}>Fingerprint input</CardTitle>
            <label>Text<textarea value={hashText} disabled={!!hashFile} rows={5} onChange={(event) => { setHashText(event.target.value); setDigest(''); }} /></label>
            <FilePicker file={hashFile} label="Choose a file to hash" onChange={(file) => { setHashFile(file); setDigest(''); }} />
            <div className="crypto-choice" role="group" aria-label="Hash algorithm">
              {['SHA-256', 'SHA-512'].map((name) => <button type="button" key={name} aria-pressed={hashAlg === name}
                onClick={() => { setHashAlg(name); setDigest(''); }}>{name}</button>)}
            </div>
            <button className="primary" disabled={busy}><Hash size={17} /> Generate {hashAlg}</button>
          </form>
          <section className="card">
            <CardTitle icon={Clipboard}>Compare fingerprints</CardTitle>
            <output className="digest mono" aria-live="polite">{digest || 'Generated digest appears here.'}</output>
            <label>Reference {hashAlg} (optional)<input className="mono" value={expected} maxLength={hexLength} onChange={(event) => setExpected(event.target.value.trim())} placeholder={'Paste ' + hexLength + ' hexadecimal characters'} /></label>
            {digest && expected && <p role="status">{!new RegExp('^[a-f\\d]{' + hexLength + '}$', 'i').test(expected) ? 'Enter all ' + hexLength + ' hexadecimal characters.' :
              digest === expected.toLowerCase() ? 'Match · fingerprints are identical.' : 'Mismatch · fingerprints differ.'}</p>}
          </section>
        </div>}
        {view === 5 && <CryptoDesk />}
        {view === 4 && <Dashboard user={user} csrfToken={csrfToken} navigate={navigate} onAccountChange={onExpired} section={dashboardSection} onSectionChange={setDashboardSection} />}
        {view === 3 && <Evaluation evaluation={evaluation} onCase={(type) => {
          const labels = { correct: 'Valid package', wrong: 'Different panel package', altered: 'Altered ciphertext package' };
          useSource(evaluation.cases[type], labels[type], evaluation.privateKey);
        }} />}
      </div>
    </main>
  </div>;
}

function Evaluation({ evaluation, onCase }) {
  if (!evaluation) return <section className="card empty"><FlaskConical size={30} /><h2>Ready to evaluate</h2><p>Run seven checks and benchmark synthetic files from 16 KiB to 4 MiB.</p></section>;
  const { rows, timings, environment, measuredAt } = evaluation;
  const max = Math.max(0.01, ...timings.flatMap(({ sealMs, openMs }) => [sealMs, openMs]));
  return <div className="stack">
    <section className="card">
      <CardTitle icon={ShieldCheck}>Correctness and rejection checks</CardTitle>
      <p className="muted">{rows.filter((row) => row[2]).length} of {rows.length} checks passed.</p>
      <div className="table-scroll"><table><thead><tr><th>Scenario</th><th>Expected outcome</th><th>Result</th></tr></thead>
      <tbody>{rows.map(([name, expected, passed]) => <tr key={name}><th scope="row">{name}</th><td>{expected}</td><td className={passed ? 'pass' : 'fail'}>{passed ? <><Check size={15} /> Pass</> : 'Fail · unexpected outcome'}</td></tr>)}</tbody></table></div>
      <div className="actions">
        <button onClick={() => onCase('correct')}>Try valid package</button>
        <button onClick={() => onCase('wrong')}>Try wrong panel</button>
        <button onClick={() => onCase('altered')}>Try altered ciphertext</button>
      </div>
    </section>
    <section className="card">
      <CardTitle icon={FlaskConical}>Package performance</CardTitle>
      <p className="muted">Median of five runs per size after one warm-up. Timings include key import, wrapping or unwrapping, encryption or decryption, and Base64 conversion. Key generation and network time are excluded.</p>
      <div className="chart">{timings.map(({ kib, sealMs, openMs }) => <div key={kib} className="chart-row">
        <strong>{kib.toLocaleString()} KiB</strong><div>
          <div className="bar-row"><progress value={sealMs} max={max} aria-label={'Seal ' + kib + ' KiB'} /><span>Seal {sealMs.toFixed(2)} ms</span></div>
          <div className="bar-row open"><progress value={openMs} max={max} aria-label={'Open ' + kib + ' KiB'} /><span>Open {openMs.toFixed(2)} ms</span></div>
        </div>
      </div>)}</div>
      <p className="caption">{measuredAt} · {environment}</p>
      <button onClick={() => download('vault-evaluation.json', JSON.stringify({ rows, timings, environment, measuredAt, trials: 5 }, null, 2), 'application/json')}><ArrowDownToLine size={16} /> Export results</button>
    </section>
  </div>;
}

createRoot(document.getElementById('root')).render(<AuthGate>{(session) => <App {...session} />}</AuthGate>);
