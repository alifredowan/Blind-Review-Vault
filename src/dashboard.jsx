import { useEffect, useRef, useState } from 'react';
import {
  Activity, ArrowDownToLine, ArrowRight, ArrowUpRight, Check, CircleUserRound, Clock3, FilePlus2,
  FileText, FlaskConical, Hash, KeyRound, LockKeyhole, LogOut, MailCheck, Monitor, Search, Settings2, ShieldAlert, ShieldCheck, Smartphone, Users, X,
} from 'lucide-react';
import { authRequest } from './auth.jsx';
import { PasswordRules, passwordProblem } from './account-setup.jsx';
import './dashboard.css';

const shortcuts = [
  { view: 1, icon: ArrowDownToLine, title: 'Open a submission', detail: 'Retrieve and unlock a package.' },
  { view: 2, icon: Hash, title: 'Verify a fingerprint', detail: 'Compare a file or text with SHA-256.' },
  { view: 3, icon: FlaskConical, title: 'Run an evaluation', detail: 'Test recovery, tampering, and performance.' },
];

const eventIcons = {
  'Account created': CircleUserRound,
  'New device sign-in': Monitor,
  'Sign-in': Clock3,
  'Password reset': KeyRound,
  'Password changed': KeyRound,
  'Username set': CircleUserRound,
  'Two-factor authentication enabled': ShieldCheck,
  'Two-factor authentication disabled': ShieldCheck,
  'Authenticator removed': ShieldCheck,
  'Email verified': MailCheck,
  'Signed out another device': LogOut,
  'Signed out all other devices': LogOut,
  'Failed sign-in: wrong password': ShieldAlert,
  'Failed sign-in: wrong 2FA code': ShieldAlert,
};

/** Runs a search as the user types, once typing pauses. */
function useLiveSearch(query, search) {
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return undefined; }
    const timer = setTimeout(() => { void search(query.trim()); }, 300);
    return () => clearTimeout(timer);
  }, [query]);
}

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

export function Dashboard({ user, csrfToken, navigate, onAccountChange, section, onSectionChange }) {
  const [query, setQuery] = useState('');
  const [appliedQuery, setAppliedQuery] = useState('');
  const [activity, setActivity] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchError, setSearchError] = useState('');
  const latestSearch = useRef(0);
  const security = section === 'security';
  const admin = section === 'admin' && user.isAdmin;

  async function search(value) {
    const requestNumber = ++latestSearch.current;
    setSearchError('');
    setAppliedQuery(value);
    setLoading(true);
    try {
      const result = await authRequest('account/activity?' + new URLSearchParams({ q: value }));
      if (requestNumber === latestSearch.current) setActivity(result.activity);
    } catch (failure) {
      if (requestNumber === latestSearch.current) setSearchError(failure.message);
    } finally {
      if (requestNumber === latestSearch.current) setLoading(false);
    }
  }

  useEffect(() => { void search(''); }, []);
  useLiveSearch(query, search);

  return <div className="vault-dashboard">
    <div className="dashboard-heading">
      <div>
        <h1>{admin ? 'Administration' : security ? 'Account security' : 'Dashboard'}</h1>
        <p>{admin ? 'Search every account and check its security status.' : security ? 'Manage how you sign in to Blind Review Vault.' : 'Manage encrypted submissions and review recent account activity.'}</p>
      </div>
    </div>

    <nav className="dashboard-tabs" aria-label="Dashboard sections">
      <button type="button" aria-current={!security && !admin ? 'page' : undefined} onClick={() => onSectionChange('overview')}>
        <Activity size={17} aria-hidden="true" /> Overview
      </button>
      <button type="button" aria-current={security ? 'page' : undefined} onClick={() => onSectionChange('security')}>
        <Settings2 size={17} aria-hidden="true" /> Account security
      </button>
      {user.isAdmin && <button type="button" aria-current={admin ? 'page' : undefined} onClick={() => onSectionChange('admin')}>
        <Users size={17} aria-hidden="true" /> Admin
      </button>}
    </nav>

    {admin ? <AdminPanel /> : security ? <AccountSettings user={user} csrfToken={csrfToken} onAccountChange={async () => {
      await onAccountChange();
      void search(appliedQuery);
    }} /> : <>
      <section className="vault-feature">
        <div className="vault-feature-content">
          <h2>Prepare a submission</h2>
          <p>Seal a written response or attachment for your review panel.</p>
          <button type="button" className="vault-feature-action" onClick={() => navigate(0)}>
            <FilePlus2 size={18} aria-hidden="true" /> New submission <ArrowRight size={17} aria-hidden="true" />
          </button>
        </div>
        <div className="vault-feature-visual" aria-label="Submission, encryption, panel access">
          <span><FileText size={22} aria-hidden="true" /><small>Submission</small></span>
          <ArrowRight size={17} aria-hidden="true" />
          <span className="vault-feature-sealed"><LockKeyhole size={24} aria-hidden="true" /><small>Encryption</small></span>
          <ArrowRight size={17} aria-hidden="true" />
          <span><KeyRound size={22} aria-hidden="true" /><small>Panel access</small></span>
        </div>
      </section>

      <div className="vault-shortcuts" aria-label="Vault shortcuts">
        {shortcuts.map(({ view, icon: Icon, title, detail }) => <button type="button" key={view} onClick={() => navigate(view)}>
          <span className="vault-tool-icon"><Icon size={20} aria-hidden="true" /></span>
          <span><strong>{title}</strong><small>{detail}</small></span>
          <ArrowUpRight className="vault-shortcut-arrow" size={16} aria-hidden="true" />
        </button>)}
      </div>

      <div className="vault-overview-grid">
        <section className="vault-panel vault-activity">
          <div className="vault-panel-heading">
            <div><h2>Sign-in history</h2><p>Sign-ins, failed attempts, and security changes. Search by event, device, or IP.</p></div>
            <form className="vault-search" role="search" onSubmit={(event) => {
              event.preventDefault();
              void search(query.trim());
            }}>
              <Search size={17} aria-hidden="true" />
              <input aria-label="Search activity" placeholder="Search events, devices, IPs" type="search" value={query}
                onChange={(event) => setQuery(event.target.value)} maxLength={64} />
              {appliedQuery ? <button type="button" aria-label="Clear search" onClick={() => {
                setQuery('');
                void search('');
              }}><X size={15} aria-hidden="true" /></button> : null}
              <button type="submit">Search</button>
            </form>
          </div>
          {searchError ? <p role="alert" className="vault-table-message">{searchError}</p> : loading ?
            <p role="status" className="vault-table-message">Loading activity…</p> :
            activity.length ? <div className="table-scroll"><table>
              <thead><tr><th scope="col">Event</th><th scope="col">Device</th><th scope="col">Time</th></tr></thead>
              <tbody>{activity.map((row) => {
                const Icon = eventIcons[row.event] ?? Activity;
                const failed = row.event.startsWith('Failed');
                return <tr key={row.id} className={failed ? 'is-failed' : undefined}><td><span className="vault-event">
                  <span className="vault-event-icon"><Icon size={16} aria-hidden="true" /></span>{row.event}
                </span></td><td className="vault-device-cell">{row.device || '—'}{row.ip ? <small>{row.ip}</small> : null}</td>
                <td><time dateTime={row.created_at}>{dateFormat.format(new Date(row.created_at))}</time></td></tr>;
              })}</tbody>
            </table></div> : <p role="status" className="vault-table-message">
              {appliedQuery ? 'No activity matches your search.' : 'Your recent account activity will appear here.'}
            </p>}
        </section>

        <section className="vault-panel vault-security-summary">
          <span className="vault-tool-icon"><ShieldCheck size={22} aria-hidden="true" /></span>
          <h2>Account protection</h2>
          <dl>
            <div><dt>Two-factor authentication</dt><dd><SecurityStatus enabled={user.twoFactor} /></dd></div>
            <div><dt>Email address</dt><dd><span className="vault-status is-active"><Check size={13} aria-hidden="true" />Verified</span></dd></div>
            <div><dt>Device alerts</dt><dd><span className="vault-status is-active">Email</span></dd></div>
          </dl>
          <button type="button" className="vault-manage" onClick={() => onSectionChange('security')}>
            Manage security <ArrowRight size={17} aria-hidden="true" />
          </button>
        </section>
      </div>

      <SignedInDevices csrfToken={csrfToken} onChange={() => void search(appliedQuery)} />
    </>}
  </div>;
}

function SecurityStatus({ enabled }) {
  return <span className={'vault-status' + (enabled ? ' is-active' : '')}>
    {enabled && <Check size={13} aria-hidden="true" />}{enabled ? 'Enabled' : 'Off'}
  </span>;
}

function AccountSettings({ user, csrfToken, onAccountChange }) {
  const [panel, setPanel] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [working, setWorking] = useState(false);
  const [newPassword, setNewPassword] = useState('');

  function show(next) {
    setNewPassword('');
    setPanel(next);
    setNotice('');
    setError('');
  }

  async function submit(event, path, success) {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.currentTarget));
    if (path === 'account/password' && passwordProblem(data.new_password, user.username)) {
      setError(passwordProblem(data.new_password, user.username));
      return;
    }
    setWorking(true);
    setError('');
    setNotice('');
    try {
      const result = await authRequest(path, 'POST', csrfToken, data);
      if (result) {
        await onAccountChange();
        setPanel('');
            setNotice(success);
      }
    } catch (failure) { setError(failure.message); }
    finally { setWorking(false); }
  }

  function actions(label) {
    return <div className="vault-form-actions">
      <button className="primary" disabled={working}>{working ? 'Saving…' : label}</button>
      <button type="button" disabled={working} onClick={() => show('')}>Cancel</button>
    </div>;
  }

  return <div className="vault-settings-grid">
    <aside className="vault-panel vault-profile" aria-label="Account profile">
      <span className="vault-avatar" aria-hidden="true">{user.name.trim().slice(0, 1).toUpperCase()}</span>
      <h2>{user.name}</h2>
      <p>{user.email}</p>
      {user.username && <span className="vault-username">@{user.username}</span>}
    </aside>

    <section className="vault-panel vault-settings">
      <div className="vault-panel-heading"><div><h2>Sign-in methods</h2><p>Manage your credentials and verification methods.</p></div></div>
      {notice && <p className="notice vault-settings-notice" role="status">{notice}</p>}
      {error && <p className="notice error vault-settings-notice" role="alert">{error}</p>}

      <div className="vault-setting-row">
        <span className="vault-tool-icon"><KeyRound size={19} aria-hidden="true" /></span>
        <div><h3>Password</h3><p>Changing your password signs you out of other devices.</p></div>
        <button type="button" aria-expanded={panel === 'password'} aria-controls="vault-password-form" disabled={working}
          onClick={() => show(panel === 'password' ? '' : 'password')}>Change password</button>
      </div>
      {panel === 'password' && <form id="vault-password-form" className="vault-settings-form"
        onSubmit={(event) => submit(event, 'account/password', 'Password updated.')}>
        <label>Current password<input name="password" type="password" autoComplete="current-password" maxLength={72} required /></label>
        <label>New password<input name="new_password" type="password" autoComplete="new-password" minLength={12} maxLength={72}
          required aria-describedby="vault-password-help" onChange={(event) => setNewPassword(event.target.value)} /></label>
        <PasswordRules id="vault-password-help" value={newPassword} username={user.username} />
        <label>Confirm new password<input name="new_password_confirmation" type="password" autoComplete="new-password"
          minLength={12} maxLength={72} required /></label>
        <VerificationCode />
        {actions('Update password')}
      </form>}

      <div className="vault-setting-row">
        <span className="vault-tool-icon"><ShieldCheck size={19} aria-hidden="true" /></span>
        <div><h3>Authenticator app <SecurityStatus enabled={user.twoFactor} /></h3><p>Required at every sign-in and for security changes.</p></div>
        <button type="button" aria-expanded={panel === 'authenticator'} aria-controls="vault-authenticator-form" disabled={working}
          onClick={() => show(panel === 'authenticator' ? '' : 'authenticator')}>
          Replace authenticator
        </button>
      </div>
      {panel === 'authenticator' && <form id="vault-authenticator-form" className="vault-settings-form"
        onSubmit={(event) => submit(event, 'account/2fa/replace', '')}>
        <p className="muted">Two-factor authentication is required. Use this if you are moving to a new phone: the current
          authenticator is removed and you set up the new one right away. Other devices are signed out.</p>
        <label>Current password<input name="password" type="password" autoComplete="current-password" maxLength={72} required /></label>
        <VerificationCode />
        {actions('Replace authenticator')}
      </form>}

      {!user.username && <>
        <div className="vault-setting-row">
          <span className="vault-tool-icon"><CircleUserRound size={19} aria-hidden="true" /></span>
          <div><h3>Username</h3><p>Add a username to use at sign-in.</p></div>
          <button type="button" aria-expanded={panel === 'username'} aria-controls="vault-username-form" disabled={working}
            onClick={() => show(panel === 'username' ? '' : 'username')}>Add username</button>
        </div>
        {panel === 'username' && <form id="vault-username-form" className="vault-settings-form"
          onSubmit={(event) => submit(event, 'account/username', 'Username added.')}>
          <label>New username<input name="username" minLength={3} maxLength={32} pattern="[A-Za-z0-9_]+" required /></label>
          <label>Current password<input name="password" type="password" autoComplete="current-password" required /></label>
          <VerificationCode />
          {actions('Save username')}
        </form>}
      </>}
      <div className="vault-setting-row">
        <span className="vault-tool-icon"><Monitor size={19} aria-hidden="true" /></span>
        <div><h3>New-device alerts</h3><p>A new browser sign-in triggers an alert to your account email.</p></div>
      </div>
    </section>
  </div>;
}

function VerificationCode() {
  return <label>Verification code<input name="code" inputMode="numeric" pattern="[0-9]{6}" maxLength={6}
    required autoComplete="one-time-code" /></label>;
}

function AdminPanel() {
  const [query, setQuery] = useState('');
  const [applied, setApplied] = useState('');
  const [rows, setRows] = useState([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const latest = useRef(0);

  async function search(value) {
    const requestNumber = ++latest.current;
    setApplied(value);
    setError('');
    setLoading(true);
    try {
      const result = await authRequest('admin/users?' + new URLSearchParams({ q: value }));
      if (requestNumber === latest.current) { setRows(result.users); setTotal(result.total); }
    } catch (failure) {
      if (requestNumber === latest.current) setError(failure.message);
    } finally {
      if (requestNumber === latest.current) setLoading(false);
    }
  }

  useEffect(() => { void search(''); }, []);
  useLiveSearch(query, search);

  return <section className="vault-panel vault-activity vault-admin">
    <div className="vault-panel-heading">
      <div><h2>All accounts</h2><p>{total} account{total === 1 ? '' : 's'} in the vault. Search by name, username, or email.</p></div>
      <form className="vault-search" role="search" onSubmit={(event) => { event.preventDefault(); void search(query.trim()); }}>
        <Search size={17} aria-hidden="true" />
        <input aria-label="Search accounts" placeholder="Search accounts" type="search" value={query}
          onChange={(event) => setQuery(event.target.value)} maxLength={64} />
        {applied ? <button type="button" aria-label="Clear search" onClick={() => { setQuery(''); void search(''); }}>
          <X size={15} aria-hidden="true" /></button> : null}
        <button type="submit">Search</button>
      </form>
    </div>
    {error ? <p role="alert" className="vault-table-message">{error}</p> : loading ?
      <p role="status" className="vault-table-message">Loading accounts…</p> :
      rows.length ? <div className="table-scroll"><table>
        <thead><tr><th scope="col">Name</th><th scope="col">Username</th><th scope="col">Email</th>
          <th scope="col">Email verified</th><th scope="col">2FA</th><th scope="col">Last sign-in</th></tr></thead>
        <tbody>{rows.map((row) => <tr key={row.id}>
          <td>{row.name}{row.is_admin ? <span className="vault-status is-active vault-admin-badge">Admin</span> : null}</td>
          <td>{row.username ? '@' + row.username : '—'}</td>
          <td>{row.email}</td>
          <td><SecurityStatus enabled={row.verified} /></td>
          <td><SecurityStatus enabled={row.two_factor} /></td>
          <td>{row.last_sign_in ? <time dateTime={row.last_sign_in}>{dateFormat.format(new Date(row.last_sign_in))}</time> : 'Never'}</td>
        </tr>)}</tbody>
      </table></div> : <p role="status" className="vault-table-message">
        {applied ? 'No accounts match your search.' : 'No accounts yet.'}
      </p>}
  </section>;
}

function SignedInDevices({ csrfToken, onChange }) {
  const [devices, setDevices] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [working, setWorking] = useState('');

  async function load() {
    try {
      setDevices((await authRequest('account/devices')).devices);
      setError('');
    } catch (failure) { setError(failure.message); }
    finally { setLoading(false); }
  }

  useEffect(() => {
    void load();
    const timer = setInterval(() => { void load(); }, 30000);
    return () => clearInterval(timer);
  }, []);

  async function signOut(path, data, key) {
    setWorking(key);
    setNotice('');
    setError('');
    try {
      setNotice((await authRequest(path, 'POST', csrfToken, data)).message);
      await load();
      onChange();
    } catch (failure) { setError(failure.message); }
    finally { setWorking(''); }
  }

  const others = devices.filter((device) => !device.current).length;

  return <section className="vault-panel vault-devices">
    <div className="vault-panel-heading">
      <div><h2>Signed-in devices</h2><p>Every browser that is signed in to your account right now.</p></div>
      {others > 0 && <button type="button" className="vault-danger" disabled={!!working}
        onClick={() => signOut('account/devices/sign-out-others', {}, 'all')}>
        <LogOut size={15} aria-hidden="true" /> {working === 'all' ? 'Signing out…' : 'Sign out all other devices'}
      </button>}
    </div>
    {notice && <p className="notice vault-settings-notice" role="status">{notice}</p>}
    {error && <p className="notice error vault-settings-notice" role="alert">{error}</p>}
    {loading ? <p role="status" className="vault-table-message">Loading devices…</p> :
      <ul className="vault-device-list">
        {devices.map((device) => {
          const Icon = /Android|iPhone|iPad/.test(device.label) ? Smartphone : Monitor;
          return <li key={device.key} className={device.current ? 'is-current' : undefined}>
            <span className="vault-tool-icon"><Icon size={19} aria-hidden="true" /></span>
            <span className="vault-device-text">
              <strong>{device.label}{device.current && <span className="vault-status is-active">This device</span>}</strong>
              <small>{device.ip} · active {dateFormat.format(new Date(device.lastActive))}</small>
            </span>
            {!device.current && <button type="button" className="vault-danger" disabled={!!working} aria-label={'Sign out ' + device.label}
              onClick={() => signOut('account/devices/sign-out', { key: device.key }, device.key)}>
              {working === device.key ? 'Signing out…' : 'Sign out'}
            </button>}
          </li>;
        })}
      </ul>}
  </section>;
}
