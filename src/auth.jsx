import { useEffect, useState } from 'react';
import { Archive, ArrowRight, Eye, EyeOff, Inbox, KeyRound, LockKeyhole, ShieldAlert, ShieldCheck, Smartphone } from 'lucide-react';
import {
  CodeInput, PasswordRules, passwordProblem, QrCode, TwoFactorStep, useCountdown, VerifyEmailStep,
} from './account-setup.jsx';
import { DevMailbox } from './mailbox.jsx';

export async function authRequest(path, method = 'GET', csrfToken, data) {
  const headers = { Accept: 'application/json' };
  if (method === 'POST') {
    headers['Content-Type'] = 'application/json';
    headers['X-CSRF-TOKEN'] = csrfToken;
  }
  let response;
  try {
    response = await fetch('/api/' + path, {
      method, headers, body: data ? JSON.stringify(data) : undefined, cache: 'no-store',
    });
  } catch {
    throw new Error('The vault server is unreachable. Try again when Laravel is running.');
  }

  const result = await response.json().catch(() => null);
  if (!response.ok || !result) {
    if (response.status === 419) throw new Error('Your session expired. Try again to start a new session.');
    const messages = Object.values(result?.errors ?? {}).flat();
    const error = new Error(messages[0] || result?.message || 'The vault could not complete the request. Try again.');
    error.status = response.status;
    error.retryAfter = result?.retryAfter;
    error.attemptsLeft = result?.attemptsLeft;
    throw error;
  }
  return result;
}

export function AuthGate({ children }) {
  const [session, setSession] = useState(null);
  const [loading, setLoading] = useState(true);
  const [problem, setProblem] = useState('');
  const [resetLink, setResetLink] = useState(() => {
    const url = new URL(window.location.href);
    return url.searchParams.has('reset') ? {
      token: url.searchParams.get('reset'), email: url.searchParams.get('email') || '',
    } : null;
  });

  async function refresh({ quiet = false } = {}) {
    if (!quiet) { setLoading(true); setProblem(''); }
    try { setSession(await authRequest('session')); }
    catch (error) { if (!quiet) setProblem(error.message); }
    finally { if (!quiet) setLoading(false); }
  }

  // "This wasn't me" link from a new-device email: only our own signed API path is accepted.
  const [securePath, setSecurePath] = useState(() => {
    const value = new URL(window.location.href).searchParams.get('secure') || '';
    return /^\/api\/security\/not-me\/\d+\/\d+\?/.test(value) ? value : '';
  });
  const [mailboxOpen, setMailboxOpen] = useState(false);

  const [verifiedNotice] = useState(() => {
    const value = new URL(window.location.href).searchParams.get('verified');
    return value === '1' ? 'Email confirmed. Sign in to continue.' : value === '0' ? 'That confirmation link is invalid.' : '';
  });

  useEffect(() => {
    void refresh();
    if (resetLink || verifiedNotice || securePath) window.history.replaceState(null, '', window.location.pathname);
  }, []);

  async function authenticate(mode, data) {
    const fresh = await authRequest('session');
    const result = await authRequest(mode, 'POST', fresh.csrfToken, data);
    if (mode === 'reset-password') {
      setSession({ ...fresh, user: null, challenge: false, setup: null });
      return result.message;
    }
    if (mode === 'forgot-password') return result.message;
    setSession(result);
  }

  async function logout() {
    try { setSession(await authRequest('logout', 'POST', session.csrfToken)); }
    catch (error) {
      const fresh = await authRequest('session').catch(() => null);
      if (fresh && !fresh.user) { setSession(fresh); return; }
      throw error;
    }
  }

  const user = session?.user;
  if (mailboxOpen && session?.devMailbox) {
    return <div className="auth-mailbox"><DevMailbox csrfToken={session.csrfToken} onClose={() => setMailboxOpen(false)} /></div>;
  }
  if (user && !resetLink && !securePath && user.emailVerified && user.twoFactor) {
    return children({ ...session, logout, onExpired: () => refresh({ quiet: true }) });
  }

  return <div className="auth-layout">
    <aside className="auth-cover">
      <div className="brand"><div className="brand-icon"><Archive size={23} /></div><div>Blind Review<br /><strong>Vault</strong></div></div>
      <div className="auth-cover-content">
        <span className="auth-seal"><LockKeyhole size={38} aria-hidden="true" /></span>
        <h1>Secure vault</h1>
        <p>Password, authenticator app, and encryption that only this vault can open.</p>
        <div className="auth-protocol"><ShieldCheck size={18} /> Password + authenticator app</div>
      </div>
    </aside>
    <main className="auth-main">
      {loading ? <p role="status" className="auth-loading">Connecting to the vault…</p> :
        securePath ? <NotMe path={securePath} onDone={() => { setSecurePath(''); void refresh({ quiet: true }); }} /> :
        problem ? <section className="auth-form"><h2>Connect to the vault</h2><p role="alert">{problem}</p><button onClick={() => refresh()}>Retry connection</button></section> :
        user && !resetLink && !user.emailVerified ? <VerifyEmailStep user={user} csrfToken={session.csrfToken} onRefresh={refresh} onLogout={logout} /> :
        user && !resetLink ? <TwoFactorStep csrfToken={session.csrfToken} onRefresh={() => refresh({ quiet: true })} onLogout={logout} /> :
        <AuthForm onSubmit={authenticate} challenge={session?.challenge} setup={session?.setup} resetLink={resetLink}
          clearReset={() => setResetLink(null)} initialNotice={verifiedNotice} />}
      {session?.devMailbox && !loading && <button type="button" className="text-button auth-mailbox-link" onClick={() => setMailboxOpen(true)}>
        <Inbox size={15} aria-hidden="true" /> Dev mailbox (emails without SMTP)</button>}
    </main>
  </div>;
}

function NotMe({ path, onDone }) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);

  async function secure() {
    setBusy(true);
    try {
      const fresh = await authRequest('session');
      setResult({ ok: true, message: (await authRequest(path.slice('/api/'.length), 'POST', fresh.csrfToken, {})).message });
    } catch (failure) {
      setResult({ ok: false, message: failure.status === 403 ? 'This link is invalid or has expired.' : failure.message });
    } finally { setBusy(false); }
  }

  return <section className="auth-form auth-animate">
    <div className="auth-form-icon"><ShieldAlert size={23} aria-hidden="true" /></div>
    <h2>This wasn't me</h2>
    {result ? <>
      <p className={'notice' + (result.ok ? '' : ' error')} role="status">{result.message}</p>
      <button className="primary" type="button" onClick={onDone}>Go to sign in <ArrowRight size={17} /></button>
    </> : <>
      <p className="muted">If you did not sign in on that new device, secure your account now. This will:</p>
      <ul className="not-me-list">
        <li>sign out every device, including the unknown one</li>
        <li>block your current password so it stops working</li>
        <li>email you a link to choose a new password</li>
      </ul>
      <button className="primary" type="button" disabled={busy} onClick={secure}>{busy ? 'Securing…' : 'Secure my account'}</button>
      <div className="auth-switch"><button className="text-button" type="button" disabled={busy} onClick={onDone}>It was me, cancel</button></div>
    </>}
  </section>;
}

function LoginPasswordField() {
  const [visible, setVisible] = useState(false);
  const action = visible ? 'Hide password' : 'Show password';

  return <>
    <label className="login-password-label" htmlFor="login-password">Password</label>
    <div className="login-password-field">
      <input id="login-password" name="password" type={visible ? 'text' : 'password'}
        autoComplete="current-password" autoCapitalize="none" spellCheck={false} maxLength={72} required />
      <button type="button" aria-label={action} title={action} onClick={() => setVisible(!visible)}>
        {visible ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
      </button>
    </div>
  </>;
}

function AuthForm({ onSubmit, challenge, setup, resetLink, clearReset, initialNotice }) {
  const [screen, setScreen] = useState(resetLink ? 'reset-password' : 'login');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState(initialNotice || '');
  const [password, setPassword] = useState('');
  const [username, setUsername] = useState('');
  const [code, setCode] = useState('');
  const [backup, setBackup] = useState(false);
  const [locked, lockFor] = useCountdown();
  const mode = challenge && !resetLink ? 'challenge' : screen;
  const registering = mode === 'register';
  const resetting = mode === 'reset-password';
  const newPassword = registering || resetting;
  const recovery = mode === 'forgot-password';
  const enrolling = mode === 'challenge' && !!setup;
  const titles = {
    'login': 'Welcome back', 'register': 'Create an account',
    'challenge': enrolling ? 'Set up your authenticator' : 'One more step',
    'forgot-password': 'Recover your account', 'reset-password': 'Choose a new password',
  };

  async function send(data) {
    setError('');
    setNotice('');
    setBusy(true);
    try {
      const message = await onSubmit(mode, resetting ? { ...data, token: resetLink.token } : data);
      if (message) setNotice(message);
      if (resetting) { clearReset(); setScreen('login'); }
    } catch (failure) {
      if (failure.retryAfter) { lockFor(failure.retryAfter); setError(''); }
      else setError(failure.message);
      setCode('');
    } finally { setBusy(false); }
  }

  function submit(event) {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.currentTarget));
    if (newPassword) {
      const problem = passwordProblem(data.password, data.username);
      if (problem) { setError(problem); return; }
      if (data.password !== data.password_confirmation) { setError('The two passwords are different.'); return; }
    }
    void send(data);
  }

  async function switchTo(next) {
    setError('');
    setNotice('');
    if (challenge) {
      try { await onSubmit('challenge/cancel'); }
      catch (failure) { setError(failure.message); return; }
    }
    if (resetLink) clearReset();
    setPassword('');
    setCode('');
    setScreen(next);
  }

  const blocked = busy || locked > 0;

  return <form key={mode} className="auth-form auth-animate" onSubmit={submit}>
    <div className="auth-form-icon">{mode === 'challenge' ? <Smartphone size={23} aria-hidden="true" /> : <KeyRound size={23} aria-hidden="true" />}</div>
    <h2>{titles[mode]}</h2>
    {mode === 'login' && <p className="muted">Sign in with your username or email. Two-factor authentication keeps your workspace safe.</p>}
    {mode === 'register' && <p className="muted">It takes a minute. Next you will link an authenticator app.</p>}
    {mode === 'challenge' && !enrolling && <p className="muted">{backup ? 'Type one of the backup codes you saved when you set up two-factor authentication. Each code works once.'
      : 'Open your authenticator app and type the 6-digit code it shows.'}</p>}
    {enrolling && <>
      <p className="muted">Two-factor authentication is required. Scan this with Google Authenticator, Microsoft Authenticator, or Authy.</p>
      <QrCode value={setup.uri} />
      <p className="totp-key mono" aria-label="Setup key">{setup.secret.match(/.{1,4}/g).join(' ')}</p>
      <p className="muted totp-hint">Can't scan? Add the key above as a time-based account.</p>
    </>}
    {locked > 0 ? <p className="notice error" role="alert">Too many tries. Take a breath and try again in {locked} s.</p> :
      error && <p className="notice error" role="alert">{error}</p>}
    {notice && <p className="notice" role="status">{notice}</p>}
    {registering && <>
      <label>Display name<input name="name" autoComplete="name" maxLength={100} required autoFocus /></label>
      <label>Username<input name="username" autoComplete="username" minLength={3} maxLength={32} pattern="[A-Za-z0-9_]+" required
        title="3 to 32 letters, numbers, or _" onChange={(event) => setUsername(event.target.value)} /></label>
    </>}
    {(registering || resetting || recovery) && <label>Email address<input name="email" type="email"
      autoComplete="email" defaultValue={resetLink?.email} maxLength={254} required autoFocus={recovery || resetting} /></label>}
    {mode === 'login' && <label>Username or email<input name="identifier" autoComplete="username" maxLength={254} required autoFocus /></label>}
    {mode === 'challenge' && (backup ? <label>Backup code<input name="code" className="mono" value={code} disabled={blocked}
      autoComplete="off" autoCapitalize="none" spellCheck={false} placeholder="xxxx-xxxx" maxLength={20} required autoFocus
      onChange={(event) => setCode(event.target.value)} /></label> : <CodeInput value={code} onChange={setCode} disabled={blocked}
      onComplete={(value) => { if (!blocked) void send({ code: value }); }} />)}
    {mode === 'login' && <LoginPasswordField />}
    {newPassword && <label>Password<input name="password" type="password" autoComplete="new-password" minLength={12}
      maxLength={72} aria-describedby="password-help" required
      onChange={(event) => setPassword(event.target.value)} /></label>}
    {newPassword && <>
      <PasswordRules id="password-help" value={password} username={registering ? username : ''} />
      <label>Confirm password<input name="password_confirmation" type="password" autoComplete="new-password" minLength={12} maxLength={72} required /></label>
    </>}
    <button className="primary" disabled={blocked || (mode === 'challenge' && (backup ? code.trim().length < 8 : code.length !== 6))}>{busy ? (mode === 'challenge' ? 'Checking…' : 'Please wait…') : ({
      'login': 'Sign in', 'register': 'Create account', 'challenge': enrolling ? 'Verify and finish' : 'Verify',
      'forgot-password': 'Send reset link', 'reset-password': 'Reset password',
    })[mode]} {!busy && <ArrowRight size={17} />}</button>
    <div className="auth-switch">
      {mode === 'login' ? <>
        <button className="text-button" type="button" disabled={busy} onClick={() => switchTo('register')}>New here? Create an account</button>
        <button className="text-button" type="button" disabled={busy} onClick={() => switchTo('forgot-password')}>Forgot password?</button>
      </> : <>
        <button className="text-button" type="button" disabled={busy} onClick={() => switchTo('login')}>Back to sign in</button>
        {mode === 'challenge' && !enrolling && <button className="text-button" type="button" disabled={busy}
          onClick={() => { setBackup(!backup); setCode(''); setError(''); }}>{backup ? 'Use authenticator code' : 'Lost your phone? Use a backup code'}</button>}
      </>}
    </div>
  </form>;
}
