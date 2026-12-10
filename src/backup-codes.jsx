import { useState } from 'react';
import { ArrowDownToLine, Clipboard, KeyRound } from 'lucide-react';
import { authRequest } from './auth.jsx';
import { download } from './files.jsx';

/** Shown once after 2FA setup or after creating new codes, until the user confirms they saved them. */
export function BackupCodesDialog({ codes, csrfToken, onDone }) {
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const text = 'Blind Review Vault backup codes\nEach code works once. Keep them somewhere safe.\n\n' + codes.join('\n') + '\n';

  async function done() {
    setBusy(true);
    try { await authRequest('account/backup-codes/saved', 'POST', csrfToken); } catch { /* the dialog still closes */ }
    await onDone();
    setBusy(false);
  }

  return <div className="lab-overlay" role="dialog" aria-modal="true" aria-labelledby="backup-title">
    <section className="card backup-dialog">
      <h2 className="card-title" id="backup-title"><KeyRound size={20} aria-hidden="true" /> Save your backup codes</h2>
      <p className="muted">If you lose your phone, sign in with one of these instead of the 6-digit code. Each code works once.
        This is the only time they are shown.</p>
      <ol className="backup-list mono">{codes.map((code) => <li key={code}>{code}</li>)}</ol>
      <div className="actions">
        <button type="button" onClick={() => download('vault-backup-codes.txt', text)}><ArrowDownToLine size={16} /> Download</button>
        <button type="button" onClick={() => navigator.clipboard?.writeText(text).then(() => setCopied(true))}>
          <Clipboard size={16} /> {copied ? 'Copied' : 'Copy'}</button>
        <button type="button" className="primary" disabled={busy} onClick={done}>I saved them</button>
      </div>
    </section>
  </div>;
}
