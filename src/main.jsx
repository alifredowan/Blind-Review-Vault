import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Archive, ChevronRight, FlaskConical, Hash, Inbox, LayoutDashboard, LockKeyhole, LockKeyholeOpen, ShieldCheck } from 'lucide-react';
import { AuthGate } from './auth.jsx';
import { Dashboard } from './dashboard.jsx';
import { CryptoDesk } from './crypto-desk.jsx';
import { HashDesk } from './hash-desk.jsx';
import { SecurityLab } from './security-lab.jsx';
import { DevMailbox } from './mailbox.jsx';
import { BackupCodesDialog } from './backup-codes.jsx';
import { IdleTimeout } from './idle.jsx';
import './style.css';
import './lab.css';

const views = {
  dashboard: { name: 'Dashboard', icon: LayoutDashboard },
  crypto: { name: 'Encrypt & Decrypt', icon: LockKeyholeOpen, text: 'Encrypt and decrypt text or files locally with a secret key k or an RSA key pair.' },
  hash: { name: 'Hash Desk', icon: Hash, text: 'Generate a SHA-256 or SHA-512 fingerprint for text or a file, then compare it with a reference.' },
  lab: { name: 'Security Lab', icon: FlaskConical, text: 'Try SQL injection, XSS, and CSRF attacks against the vault and watch each one fail.' },
  mailbox: { name: 'Dev mailbox', icon: Inbox, text: 'Emails and SMS alerts captured in local development.' },
};

function App({ user, csrfToken, backupCodes, devMailbox, logout, onExpired }) {
  const [view, setView] = useState('dashboard');
  const [dashboardSection, setDashboardSection] = useState('overview');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const workspace = useRef(null);
  const previousView = useRef(view);

  // Move keyboard focus to the new page heading after navigation.
  useEffect(() => {
    if (previousView.current === view) return;
    previousView.current = view;
    workspace.current?.querySelector('h1')?.focus();
  }, [view]);

  const menu = ['dashboard', 'crypto', 'hash', 'lab', ...(devMailbox ? ['mailbox'] : [])];

  function navigate(next) { setView(next); setStatus(''); if (next === 'dashboard') setDashboardSection('overview'); }

  async function signOut() {
    setBusy(true);
    try { await logout(); } catch (error) { setStatus(error.message); } finally { setBusy(false); }
  }

  return <div className="shell">
    <a className="skip-link" href="#vault-workspace">Skip to workspace</a>
    <IdleTimeout onTimeout={() => logout().catch(() => onExpired())} />
    {backupCodes?.length > 0 && <BackupCodesDialog codes={backupCodes} csrfToken={csrfToken} onDone={onExpired} />}
    <aside className="sidebar">
      <div className="brand"><div className="brand-icon"><Archive size={22} /></div><div>Blind Review<br /><strong>Vault</strong></div></div>
      <nav aria-label="Vault sections">
        {menu.map((key) => { const { name, icon: Icon } = views[key]; return <button key={key} type="button" disabled={busy}
          aria-current={key === view ? 'page' : undefined} onClick={() => navigate(key)}>
          <Icon size={19} aria-hidden="true" /> <span>{name}</span>{key === view && <ChevronRight size={15} aria-hidden="true" />}
        </button>; })}
      </nav>
      <div className="sidebar-foot"><ShieldCheck size={19} /> Browser-side encryption</div>
    </aside>
    <main>
      <header className="top"><span>SECURE WORKSPACE</span><div className="account"><span className="protocol"><LockKeyhole size={14} /> 2FA · bcrypt · AES-GCM</span><span className="top-avatar" aria-hidden="true">{user.name.trim().slice(0, 1).toUpperCase()}</span><span className="account-name">{user.name}</span><button disabled={busy} onClick={signOut}>Sign out</button></div></header>
      <div id="vault-workspace" ref={workspace} tabIndex={-1} className={view === 'dashboard' ? 'workspace workspace-dashboard' : 'workspace'}>
        {view !== 'dashboard' && <section className="hero">
          <div><p className="eyebrow">BLIND REVIEW VAULT</p><h1 tabIndex={-1}>{views[view].name}</h1><p>{views[view].text}</p></div>
        </section>}
        {status && <div className="notice error" role="alert">{status}</div>}
        {view === 'dashboard' && <Dashboard user={user} csrfToken={csrfToken} navigate={navigate} onAccountChange={onExpired}
          section={dashboardSection} onSectionChange={setDashboardSection} />}
        {view === 'crypto' && <CryptoDesk />}
        {view === 'hash' && <HashDesk />}
        {view === 'lab' && <SecurityLab csrfToken={csrfToken} />}
        {view === 'mailbox' && devMailbox && <DevMailbox csrfToken={csrfToken} />}
      </div>
    </main>
  </div>;
}

createRoot(document.getElementById('root')).render(<AuthGate>{(session) => <App {...session} />}</AuthGate>);
