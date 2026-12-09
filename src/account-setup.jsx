import { useEffect, useState } from 'react';
import { ArrowRight, Check, LogOut, MailCheck, RefreshCw, ShieldCheck, X } from 'lucide-react';
import QRCode from 'qrcode';
import { authRequest } from './auth.jsx';

// Mirrors the server policy in backend/app/Providers/AppServiceProvider.php.
// The server also rejects passwords found in known data breaches.
export const passwordChecks = [
  ['At least 12 characters', (value) => value.length >= 12],
  ['An uppercase letter', (value) => /\p{Lu}/u.test(value)],
  ['A lowercase letter', (value) => /\p{Ll}/u.test(value)],
  ['A number', (value) => /\p{N}/u.test(value)],
  ['A symbol', (value) => /[\p{Z}\p{S}\p{P}]/u.test(value)],
];

export function PasswordRules({ value, id }) {
  return <ul id={id} className="password-rules" aria-label="Password requirements">
    {passwordChecks.map(([label, test]) => {
      const passed = test(value);
      return <li key={label} className={passed ? 'is-met' : ''}>
        {passed ? <Check size={13} aria-hidden="true" /> : <X size={13} aria-hidden="true" />}{label}
      </li>;
    })}
    <li className="password-rules-note">Not found in known data breaches (checked on the server)</li>
  </ul>;
}

export function passwordProblem(value) {
  const missing = passwordChecks.find(([, test]) => !test(value));
  return missing ? 'Password needs: ' + missing[0].toLowerCase() + '.' : '';
}

function SetupShell({ step, title, children, onLogout }) {
  return <section className="auth-form setup-form">
    <p className="setup-step">Account setup · Step {step} of 2</p>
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

  async function resend() {
    setBusy(true);
    setError('');
    setNotice('');
    try { setNotice((await authRequest('email/resend', 'POST', csrfToken)).message); }
    catch (failure) { setError(failure.message); }
    finally { setBusy(false); }
  }

  return <SetupShell step={1} title="Confirm your email" onLogout={onLogout}>
    <div className="auth-form-icon"><MailCheck size={23} aria-hidden="true" /></div>
    <p className="muted">We sent a confirmation link to <strong>{user.email}</strong>. Open it, then come back here.</p>
    {error && <p className="notice error" role="alert">{error}</p>}
    {notice && <p className="notice" role="status">{notice}</p>}
    <button className="primary" type="button" disabled={busy} onClick={onRefresh}>
      I confirmed my email <ArrowRight size={17} aria-hidden="true" />
    </button>
    <button type="button" disabled={busy} onClick={resend}><RefreshCw size={15} aria-hidden="true" /> Send a new link</button>
  </SetupShell>;
}

export function QrCode({ value }) {
  const [image, setImage] = useState('');
  useEffect(() => {
    let current = true;
    QRCode.toDataURL(value, { errorCorrectionLevel: 'M', margin: 1, width: 208 })
      .then((url) => { if (current) setImage(url); })
      .catch(() => { if (current) setImage(''); });
    return () => { current = false; };
  }, [value]);
  return image ? <img className="totp-qr" src={image} width={208} height={208} alt="QR code for your authenticator app" /> : null;
}

export function AuthenticatorEnrollment({ csrfToken, onDone }) {
  const [setup, setSetup] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event, path) {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.currentTarget));
    setBusy(true);
    setError('');
    try {
      const result = await authRequest(path, 'POST', csrfToken, data);
      if (path === 'account/2fa/setup') setSetup(result);
      else await onDone();
    } catch (failure) { setError(failure.message); }
    finally { setBusy(false); }
  }

  return <>
    {error && <p className="notice error" role="alert">{error}</p>}
    {setup ? <form className="totp-setup" onSubmit={(event) => submit(event, 'account/2fa/enable')}>
      <ol className="muted totp-steps">
        <li>Open Google Authenticator, Microsoft Authenticator, Authy, or another TOTP app.</li>
        <li>Scan this QR code, or type the setup key.</li>
        <li>Enter the six-digit code the app shows.</li>
      </ol>
      <QrCode value={setup.uri} />
      <output className="digest mono" aria-label="Setup key">{setup.secret.match(/.{1,4}/g).join(' ')}</output>
      <label>Verification code<input name="code" inputMode="numeric" pattern="[0-9]{6}" maxLength={6}
        autoComplete="one-time-code" required autoFocus /></label>
      <button className="primary" disabled={busy}>{busy ? 'Checking…' : 'Turn on two-factor authentication'}</button>
    </form> : <form onSubmit={(event) => submit(event, 'account/2fa/setup')}>
      <label>Current password<input name="password" type="password" autoComplete="current-password" maxLength={72} required /></label>
      <button className="primary" disabled={busy}>{busy ? 'Please wait…' : 'Show QR code'} <ArrowRight size={17} aria-hidden="true" /></button>
    </form>}
  </>;
}

export function TwoFactorStep({ csrfToken, onRefresh, onLogout }) {
  return <SetupShell step={2} title="Set up your authenticator app" onLogout={onLogout}>
    <div className="auth-form-icon"><ShieldCheck size={23} aria-hidden="true" /></div>
    <p className="muted">Two-factor authentication is required for every account. After this, each sign-in needs your password and a code from the app.</p>
    <AuthenticatorEnrollment csrfToken={csrfToken} onDone={onRefresh} />
  </SetupShell>;
}
