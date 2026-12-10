import { useEffect, useRef, useState } from 'react';
import { Check, Code2, Database, ShieldAlert, ShieldCheck, ShieldX } from 'lucide-react';
import { authRequest } from './auth.jsx';

const sqlPayloads = ["' OR 1=1 --", "admin'--", "'; DROP TABLE users; --", "' UNION SELECT password FROM users --"];
const xssPayloads = [
  '<img src=x onerror="window.__vaultXss=true">',
  '<script>window.__vaultXss=true</script>',
  '<a href="javascript:window.__vaultXss=true">Click me</a>',
];

/** Live demonstrations that SQL injection, XSS, and CSRF attacks fail against the vault. */
export function SecurityLab({ csrfToken }) {
  return <div className="lab-grid">
    <SqlInjectionCard />
    <XssCard csrfToken={csrfToken} />
    <CsrfCard csrfToken={csrfToken} />
  </div>;
}

function Verdict({ ok, children }) {
  return <p className={'lab-verdict ' + (ok ? 'is-safe' : 'is-danger')} role="status">
    {ok ? <ShieldCheck size={18} aria-hidden="true" /> : <ShieldX size={18} aria-hidden="true" />}{children}
  </p>;
}

function SqlInjectionCard() {
  const [value, setValue] = useState(sqlPayloads[0]);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function run(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try { setResult(await authRequest('lab/sqli?' + new URLSearchParams({ q: value }))); }
    catch (failure) { setError(failure.message); setResult(null); }
    finally { setBusy(false); }
  }

  return <section className="card lab-card">
    <h2 className="card-title"><Database size={20} aria-hidden="true" /> SQL injection</h2>
    <p className="muted">Type a username lookup that tries to trick the database into returning every account.</p>
    <form onSubmit={run}>
      <label>Username to look up<input className="mono" value={value} maxLength={200} onChange={(event) => setValue(event.target.value)} /></label>
      <div className="lab-chips" aria-label="Example attacks">{sqlPayloads.map((payload) =>
        <button type="button" key={payload} className="mono" onClick={() => { setValue(payload); setResult(null); }}>{payload}</button>)}</div>
      <button className="primary" disabled={busy}><ShieldAlert size={17} aria-hidden="true" /> {busy ? 'Running…' : 'Run attack'}</button>
    </form>
    {error && <p className="notice error" role="alert">{error}</p>}
    {result && <div className="lab-result">
      <p className="lab-label">A vulnerable app would build this SQL (never executed here)</p>
      <pre className="lab-code is-danger">{result.unsafeQuery}</pre>
      <p className="lab-label">The vault sends the SQL and the value separately</p>
      <pre className="lab-code">{result.query}{'\n'}-- bound value: {JSON.stringify(result.bindings[0])}</pre>
      <Verdict ok={result.matched < result.totalAccounts || result.totalAccounts === 0}>
        {result.matched} of {result.totalAccounts} accounts matched. The input was compared as plain text, so the attack returned nothing extra.
      </Verdict>
    </div>}
  </section>;
}

function XssCard({ csrfToken }) {
  const [value, setValue] = useState(xssPayloads[0]);
  const [result, setResult] = useState(null);
  const [ran, setRan] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const check = useRef();

  useEffect(() => () => clearTimeout(check.current), []);

  async function run(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setRan(null);
    window.__vaultXss = false;
    try {
      setResult(await authRequest('lab/xss', 'POST', csrfToken, { text: value }));
      // Give the browser a moment to load the "image" and fire any handler, then check the trap.
      check.current = setTimeout(() => setRan(window.__vaultXss === true), 700);
    } catch (failure) { setError(failure.message); setResult(null); }
    finally { setBusy(false); }
  }

  return <section className="card lab-card">
    <h2 className="card-title"><Code2 size={20} aria-hidden="true" /> Cross-site scripting (XSS)</h2>
    <p className="muted">Submit HTML with hidden JavaScript. If it ran, it would set a trap flag in this page.</p>
    <form onSubmit={run}>
      <label>Comment<textarea className="mono" rows={3} value={value} maxLength={500} onChange={(event) => setValue(event.target.value)} /></label>
      <div className="lab-chips" aria-label="Example attacks">{xssPayloads.map((payload) =>
        <button type="button" key={payload} className="mono" onClick={() => { setValue(payload); setResult(null); setRan(null); }}>{payload.slice(0, 26)}…</button>)}</div>
      <button className="primary" disabled={busy}><ShieldAlert size={17} aria-hidden="true" /> {busy ? 'Sending…' : 'Submit payload'}</button>
    </form>
    {error && <p className="notice error" role="alert">{error}</p>}
    {result && <div className="lab-result">
      <p className="lab-label">How the page shows the saved comment</p>
      {/* React inserts this as a text node, never as HTML. */}
      <div className="lab-rendered">{result.received}</div>
      <p className="lab-label">The same text HTML-escaped on the server</p>
      <pre className="lab-code">{result.escaped}</pre>
      {ran !== null && <Verdict ok={!ran}>{ran ? 'The script ran.' : 'The script did not run. It was shown as harmless text.'}</Verdict>}
      <p className="lab-label">Security headers on every API response</p>
      <dl className="lab-headers mono">{Object.entries(result.headers).map(([name, header]) =>
        <div key={name}><dt>{name}</dt><dd>{header}</dd></div>)}</dl>
    </div>}
  </section>;
}

function CsrfCard({ csrfToken }) {
  const [results, setResults] = useState([]);
  const [busy, setBusy] = useState(false);

  async function send(label, token) {
    setBusy(true);
    const headers = { Accept: 'application/json', 'Content-Type': 'application/json' };
    if (token) headers['X-CSRF-TOKEN'] = token;
    let entry;
    try {
      const response = await fetch('/api/lab/csrf', { method: 'POST', headers, body: '{"transfer":"everything"}', cache: 'no-store' });
      const body = await response.json().catch(() => ({}));
      entry = { label, status: response.status, message: response.status === 419 ? 'CSRF token mismatch. Request blocked.' : body.message };
    } catch {
      entry = { label, status: 0, message: 'The vault server is unreachable.' };
    }
    setResults((list) => [entry, ...list].slice(0, 4));
    setBusy(false);
  }

  return <section className="card lab-card">
    <h2 className="card-title"><ShieldAlert size={20} aria-hidden="true" /> Cross-site request forgery (CSRF)</h2>
    <p className="muted">A malicious site can make your browser send a request with your cookies, but it cannot read your
      secret CSRF token. Without the right token, Laravel refuses the request.</p>
    <div className="actions">
      <button type="button" className="vault-danger" disabled={busy} onClick={() => send('Forged token', 'forged-token-from-evil-site')}>Send forged request</button>
      <button type="button" className="vault-danger" disabled={busy} onClick={() => send('No token', '')}>Send without token</button>
      <button type="button" disabled={busy} onClick={() => send('Real token', csrfToken)}><Check size={16} aria-hidden="true" /> Send with real token</button>
    </div>
    {results.length > 0 && <ul className="lab-requests">{results.map((entry, index) =>
      <li key={results.length - index}>
        <span className={'lab-status ' + (entry.status === 200 ? 'is-safe' : 'is-blocked')}>{entry.status || '—'}</span>
        <span><strong>{entry.label}</strong><small>{entry.message}</small></span>
      </li>)}</ul>}
    <p className="caption">Also in place: session cookies are HttpOnly and SameSite=Lax, so other sites cannot read them or send them with cross-site POST requests.</p>
  </section>;
}
