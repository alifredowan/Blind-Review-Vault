import { useEffect, useRef, useState } from 'react';
import { ArrowRight, Check, LogOut, MailCheck, RefreshCw, ShieldCheck, X } from 'lucide-react';
import QRCode from 'qrcode';
import { authRequest } from './auth.jsx';

// Mirrors the server policy in backend/app/Providers/AppServiceProvider.php and AuthController::notContaining.
// The server also rejects passwords found in known data breaches.
function checks(value, username) {
  return [
    ['12 or more characters', value.length >= 12],
    ['Uppercase letter', /\p{Lu}/u.test(value)],
    ['Lowercase letter', /\p{Ll}/u.test(value)],
    ['Number', /\p{N}/u.test(value)],
    ['Symbol', /[\p{Z}\p{S}\p{P}]/u.test(value)],
    ['Does not contain your username', !!value && !(username && username.length >= 3 && value.toLowerCase().includes(username.toLowerCase()))],
  ];
}

export function PasswordRules({ value, id, username = '' }) {
  const list = checks(value, username);
  const passed = list.filter(([, ok]) => ok).length;
  const level = passed === list.length ? 'is-strong' : passed >= 4 ? 'is-fair' : 'is-weak';
  return <div id={id} className="password-strength">
    <div className="password-meter" aria-hidden="true">
      <span className={level} style={{ width: (value ? (passed / list.length) * 100 : 0) + '%' }} />
    </div>
    <ul className="password-rules" aria-label="Password requirements">
      {list.map(([label, ok]) => <li key={label} className={ok ? 'is-met' : ''}>
        {ok ? <Check size={13} aria-hidden="true" /> : <X size={13} aria-hidden="true" />}{label}
      </li>)}
    </ul>
    <p className="password-rules-note">The server also blocks passwords found in known data leaks.</p>
  </div>;
}

export function passwordProblem(value, username = '') {
  const missing = checks(value || '', username).find(([, ok]) => !ok);
  return missing ? 'Password needs: ' + missing[0].toLowerCase() + '.' : '';
}

/** Seconds left on a lockout, counting down once a second. */
export function useCountdown() {
  const [left, setLeft] = useState(0);
  useEffect(() => {
    if (left <= 0) return undefined;
    const timer = setTimeout(() => setLeft((value) => value - 1), 1000);
    return () => clearTimeout(timer);
  }, [left]);
  return [left, (seconds) => setLeft(Math.ceil(seconds))];
}

/** One large box for a 6-digit code. Digits only; calls onComplete when the sixth digit arrives. */
export function CodeInput({ value, onChange, onComplete, disabled, label = '6-digit code' }) {
  const input = useRef(null);
  useEffect(() => { if (!disabled) input.current?.focus(); }, [disabled]);
  return <label className="code-input-label">{label}
    <input ref={input} name="code" className="code-input mono" value={value} disabled={disabled}
      inputMode="numeric" autoComplete="one-time-code" placeholder="••••••" maxLength={6} required
      onChange={(event) => {
        const next = event.target.value.replace(/\D/g, '').slice(0, 6);
        onChange(next);
        if (next.length === 6 && value.length !== 6) onComplete?.(next);
      }} />
  </label>;
}

function SetupShell({ step, title, children, onLogout }) {
  return <section className="auth-form setup-form auth-animate">
    {step && <p className="setup-step">Almost done · {step}</p>}
    <h2>{title}</h2>
    {children}
    <div className="auth-switch">
      <button className="text-button" type="button" onClick={onLogout}><LogOut size={15} aria-hidden="true" /> Sign out</button>
    </div>
  </section>;
}

export function VerifyEmailStep({ user, csrfToken, onRefresh, onLogout }) {
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  // Check every 5 seconds, so the page moves on by itself once the link is opened in another tab.
  useEffect(() => {
    const timer = setInterval(() => { void onRefresh({ quiet: true }); }, 5000);
    return () => clearInterval(timer);
  }, []);

  async function resend() {
    setBusy(true);
    setError('');
    setNotice('');
    try { setNotice((await authRequest('email/resend', 'POST', csrfToken)).message); }
    catch (failure) { setError(failure.message); }
    finally { setBusy(false); }
  }

  return <SetupShell step="confirm your email" title="Check your inbox" onLogout={onLogout}>
    <div className="auth-form-icon"><MailCheck size={23} aria-hidden="true" /></div>
    <p className="muted">We sent a confirmation link to <strong>{user.email}</strong>. Open it and this page continues by itself.</p>
    <p className="setup-waiting" role="status"><span className="setup-dot" aria-hidden="true" /> Waiting for confirmation…</p>
    {error && <p className="notice error" role="alert">{error}</p>}
    {notice && <p className="notice" role="status">{notice}</p>}
    <button type="button" disabled={busy} onClick={resend}><RefreshCw size={15} aria-hidden="true" /> Send a new link</button>
  </SetupShell>;
}

export function QrCode({ value }) {
  const [image, setImage] = useState('');
  useEffect(() => {
    let current = true;
    QRCode.toDataURL(value, { errorCorrectionLevel: 'M', margin: 1, width: 200 })
      .then((url) => { if (current) setImage(url); })
      .catch(() => { if (current) setImage(''); });
    return () => { current = false; };
  }, [value]);
  return image ? <img className="totp-qr" src={image} width={200} height={200} alt="QR code for your authenticator app" />
    : <div className="totp-qr totp-qr-placeholder" aria-hidden="true" />;
}

/** Used after "Replace authenticator": the user is signed in and enrolls a new app. */
export function AuthenticatorEnrollment({ csrfToken, onDone }) {
  const [setup, setSetup] = useState(null);
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function call(path, data) {
    setBusy(true);
    setError('');
    try {
      const result = await authRequest(path, 'POST', csrfToken, data);
      if (path === 'account/2fa/setup') setSetup(result);
      else await onDone();
    } catch (failure) { setError(failure.message); setCode(''); }
    finally { setBusy(false); }
  }

  return <>
    {error && <p className="notice error" role="alert">{error}</p>}
    {setup ? <form className="totp-setup" onSubmit={(event) => { event.preventDefault(); void call('account/2fa/enable', { code }); }}>
      <p className="muted">Scan this with your authenticator app, then type the code it shows.</p>
      <QrCode value={setup.uri} />
      <p className="totp-key mono" aria-label="Setup key">{setup.secret.match(/.{1,4}/g).join(' ')}</p>
      <CodeInput value={code} onChange={setCode} disabled={busy} onComplete={(value) => void call('account/2fa/enable', { code: value })} />
      <button className="primary" disabled={busy || code.length !== 6}>{busy ? 'Checking…' : 'Verify and finish'}</button>
    </form> : <form onSubmit={(event) => { event.preventDefault(); void call('account/2fa/setup', Object.fromEntries(new FormData(event.currentTarget))); }}>
      <label>Current password<input name="password" type="password" autoComplete="current-password" maxLength={72} required autoFocus /></label>
      <button className="primary" disabled={busy}>{busy ? 'Please wait…' : 'Show QR code'} <ArrowRight size={17} aria-hidden="true" /></button>
    </form>}
  </>;
}

export function TwoFactorStep({ csrfToken, onRefresh, onLogout }) {
  return <SetupShell title="Link your new authenticator" onLogout={onLogout}>
    <div className="auth-form-icon"><ShieldCheck size={23} aria-hidden="true" /></div>
    <p className="muted">Your old authenticator was removed. Two-factor authentication is required, so link the new one to continue.</p>
    <AuthenticatorEnrollment csrfToken={csrfToken} onDone={onRefresh} />
  </SetupShell>;
}
