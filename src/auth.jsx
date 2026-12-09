import { useEffect, useState } from 'react';
import { Archive, ArrowRight, Eye, EyeOff, KeyRound, LockKeyhole, ShieldCheck } from 'lucide-react';
import { PasswordRules, passwordProblem, TwoFactorStep, VerifyEmailStep } from './account-setup.jsx';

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
    throw new Error(messages[0] || result?.message || 'The vault could not complete the request. Try again.');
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

  async function refresh() {
    setLoading(true);
    setProblem('');
    try { setSession(await authRequest('session')); }
    catch (error) { setProblem(error.message); }
    finally { setLoading(false); }
  }

  const [verifiedNotice] = useState(() => {
    const value = new URL(window.location.href).searchParams.get('verified');
    return value === '1' ? 'Email confirmed. Sign in to continue.' : value === '0' ? 'That confirmation link is invalid.' : '';
  });

  useEffect(() => {
    void refresh();
    if (resetLink || verifiedNotice) window.history.replaceState(null, '', window.location.pathname);
  }, []);

  async function authenticate(mode, data) {
    const fresh = await authRequest('session');
    const result = await authRequest(mode, 'POST', fresh.csrfToken, data);
    if (mode === 'reset-password') {
      setSession({ ...fresh, user: null, challenge: false });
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
  if (user && !resetLink && user.emailVerified && user.twoFactor) return children({ ...session, logout, onExpired: refresh });

  return <div className="auth-layout">
    <aside className="auth-cover">
      <div className="brand"><div className="brand-icon"><Archive size={23} /></div><div>Blind Review<br /><strong>Vault</strong></div></div>
      <div className="auth-cover-content">
        <span className="auth-seal"><LockKeyhole size={38} aria-hidden="true" /></span>
        <h1>Coursework review</h1>
        <p>Seal a submission for your panel, then open it with the matching private key.</p>
        <div className="auth-protocol"><ShieldCheck size={18} /> RSA-OAEP and AES-GCM</div>
      </div>
    </aside>
    <main className="auth-main">
      {loading ? <p role="status">Connecting to the vault…</p> :
        problem ? <section className="auth-form"><h2>Connect to the vault</h2><p role="alert">{problem}</p><button onClick={refresh}>Retry connection</button></section> :
        user && !resetLink && !user.emailVerified ? <VerifyEmailStep user={user} csrfToken={session.csrfToken} onRefresh={refresh} onLogout={logout} /> :
        user && !resetLink ? <TwoFactorStep csrfToken={session.csrfToken} onRefresh={refresh} onLogout={logout} /> :
        <AuthForm onSubmit={authenticate} challenge={session?.challenge} resetLink={resetLink} clearReset={() => setResetLink(null)}
          initialNotice={verifiedNotice} />}
    </main>
  </div>;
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

function AuthForm({ onSubmit, challenge, resetLink, clearReset, initialNotice }) {
  const [screen, setScreen] = useState(resetLink ? 'reset-password' : 'login');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState(initialNotice || '');
  const [password, setPassword] = useState('');
  const mode = challenge && !resetLink ? 'challenge' : screen;
  const registering = mode === 'register';
  const resetting = mode === 'reset-password';
  const newPassword = registering || resetting;
  const recovery = mode === 'forgot-password';
  const titles = {
    'login': 'Sign in to the vault', 'register': 'Create an account', 'challenge': 'Verify your sign-in',
    'forgot-password': 'Recover your account', 'reset-password': 'Choose a new password',
  };

  async function submit(event) {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.currentTarget));
    setError('');
    setNotice('');
    if (newPassword && passwordProblem(data.password)) { setError(passwordProblem(data.password)); return; }
    setBusy(true);
    try {
      const message = await onSubmit(mode, resetting ? { ...data, token: resetLink.token } : data);
      if (message) setNotice(message);
      if (resetting) { clearReset(); setScreen('login'); }
    } catch (failure) {
      setError(failure.message);
    } finally { setBusy(false); }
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
    setScreen(next);
  }

  return <form key={mode} className="auth-form" onSubmit={submit}>
    <div className="auth-form-icon"><KeyRound size={23} aria-hidden="true" /></div>
    <h2>{titles[mode]}</h2>
    {mode === 'challenge' && <p className="muted">Enter the six-digit code from your authenticator app. Three wrong codes lock sign-in for five minutes.</p>}
    {mode === 'login' && <p className="muted">Use your account to access the review workspace.</p>}
    {error && <p className="notice error" role="alert">{error}</p>}
    {notice && <p className="notice" role="status">{notice}</p>}
    {registering && <>
      <label>Display name<input name="name" autoComplete="name" maxLength={100} required /></label>
      <label>Username<input name="username" autoComplete="username" minLength={3} maxLength={32} pattern="[A-Za-z0-9_]+" required /></label>
    </>}
    {(registering || resetting || recovery) && <label>Email address<input name="email" type="email"
      autoComplete="email" defaultValue={resetLink?.email} maxLength={254} required /></label>}
    {mode === 'login' && <label>Username or email<input name="identifier" autoComplete="username" maxLength={254} required /></label>}
    {mode === 'challenge' && <label>Verification code<input name="code" autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} required /></label>}
    {mode === 'login' && <LoginPasswordField />}
    {newPassword && <>
      <label>Password<input name="password" type="password" autoComplete="new-password" minLength={12}
        maxLength={72} aria-describedby="password-help" required
        onChange={(event) => setPassword(event.target.value)} /></label>
      <PasswordRules id="password-help" value={password} />
      <label>Confirm password<input name="password_confirmation" type="password" autoComplete="new-password" minLength={12} maxLength={72} required /></label>
    </>}
    <button className="primary" disabled={busy}>{busy ? 'Please wait…' : ({
      'login': 'Sign in', 'register': 'Create account', 'challenge': 'Verify code',
      'forgot-password': 'Send reset link', 'reset-password': 'Reset password',
    })[mode]} <ArrowRight size={17} /></button>
    <div className="auth-switch">
      {mode === 'login' ? <>
        <button className="text-button" type="button" disabled={busy} onClick={() => switchTo('register')}>Create an account</button>
        <button className="text-button" type="button" disabled={busy} onClick={() => switchTo('forgot-password')}>Forgot password?</button>
      </> : <button className="text-button" type="button" disabled={busy} onClick={() => switchTo('login')}>Back to sign in</button>}
    </div>
  </form>;
}
