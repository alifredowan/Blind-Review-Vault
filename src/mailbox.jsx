import { useEffect, useState } from 'react';
import { Inbox, MessageSquareText, RefreshCw, Search, Trash2 } from 'lucide-react';
import { authRequest } from './auth.jsx';

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'medium' });

/** Shows links as clickable, everything else as plain text. Only links to this site or to localhost become links. */
function Body({ text }) {
  const parts = text.split(/(https?:\/\/\S+)/g);
  return <pre className="mailbox-body">{parts.map((part, index) => {
    if (index % 2 === 0) return part;
    let url;
    try { url = new URL(part); } catch { return part; }
    const local = url.origin === window.location.origin || ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    return local ? <a key={index} href={url.href}>{part}</a> : part;
  })}</pre>;
}

/** Development mailbox: emails and SMS the vault would have sent. Available only on the local computer. */
export function DevMailbox({ csrfToken, onClose }) {
  const [messages, setMessages] = useState([]);
  const [query, setQuery] = useState('');
  const [error, setError] = useState('');
  const [open, setOpen] = useState(null);

  async function load(value = query) {
    try {
      setMessages((await authRequest('dev/mailbox?' + new URLSearchParams({ q: value.trim() }))).messages);
      setError('');
    } catch (failure) { setError(failure.message); }
  }

  useEffect(() => {
    void load();
    const timer = setInterval(() => { void load(); }, 5000);
    return () => clearInterval(timer);
  }, [query]);

  async function clear() {
    const token = csrfToken || (await authRequest('session')).csrfToken;
    await authRequest('dev/mailbox/clear', 'POST', token).catch((failure) => setError(failure.message));
    setOpen(null);
    void load();
  }

  return <section className="card mailbox">
    <div className="mailbox-head">
      <h2 className="card-title"><Inbox size={20} aria-hidden="true" /> Dev mailbox</h2>
      <div className="actions">
        <button type="button" onClick={() => load()}><RefreshCw size={15} aria-hidden="true" /> Refresh</button>
        <button type="button" className="vault-danger" onClick={clear}><Trash2 size={15} aria-hidden="true" /> Clear</button>
        {onClose && <button type="button" onClick={onClose}>Back</button>}
      </div>
    </div>
    <p className="muted">Emails and SMS alerts the vault sent while SMTP or Twilio is not set up. This page exists only in local
      development and only answers this computer.</p>
    <label className="vault-search mailbox-search"><Search size={17} aria-hidden="true" />
      <input type="search" placeholder="Search recipient, subject, or text" aria-label="Search mailbox" value={query} maxLength={64}
        onChange={(event) => setQuery(event.target.value)} /></label>
    {error && <p className="notice error" role="alert">{error}</p>}
    {messages.length === 0 ? <p className="vault-table-message">No messages yet.</p> :
      <ul className="mailbox-list">{messages.map((message) => <li key={message.id}>
        <button type="button" aria-expanded={open === message.id} onClick={() => setOpen(open === message.id ? null : message.id)}>
          {message.channel === 'sms' ? <MessageSquareText size={17} aria-hidden="true" /> : <Inbox size={17} aria-hidden="true" />}
          <span><strong>{message.subject}</strong><small>To {message.recipient} · {dateFormat.format(new Date(message.created_at))}</small></span>
        </button>
        {open === message.id && <Body text={message.body} />}
      </li>)}</ul>}
  </section>;
}
