import { useState } from 'react';
import { ArrowDownToLine, Clipboard, Eye, EyeOff, FileText, KeyRound, LockKeyhole, LockKeyholeOpen, ShieldCheck, Type } from 'lucide-react';
import { generateKeys } from './crypto.js';
import { download, FilePicker } from './files.jsx';
import { decryptFile, decryptText, encryptFile, encryptText } from './standalone-crypto.js';
import {
  decryptFileWithKey, decryptTextWithKey, encryptFileWithKey, encryptTextWithKey, MIN_KEY,
} from './secret-crypto.js';

export function CryptoDesk() {
  const [direction, setDirection] = useState('encrypt');
  const [medium, setMedium] = useState('text');
  const [method, setMethod] = useState('secret');
  const [secretKey, setSecretKey] = useState('');
  const [confirmKey, setConfirmKey] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [publicKey, setPublicKey] = useState('');
  const [privateKey, setPrivateKey] = useState('');
  const [generated, setGenerated] = useState(null);
  const [text, setText] = useState('');
  const [file, setFile] = useState();
  const [result, setResult] = useState(null);
  const [notice, setNotice] = useState(null);
  const [pending, setPending] = useState(false);
  const encrypting = direction === 'encrypt';
  const isText = medium === 'text';
  const secret = method === 'secret';
  const key = secret ? secretKey : encrypting ? publicKey : privateKey;
  const VerbIcon = encrypting ? LockKeyhole : LockKeyholeOpen;
  const outputLabel = encrypting ? 'Encrypted text' : 'Recovered text';

  function clearResult() {
    setResult(null);
    setNotice(null);
  }

  function select(nextDirection, nextMedium, nextMethod = method) {
    setDirection(nextDirection);
    setMedium(nextMedium);
    setMethod(nextMethod);
    setConfirmKey('');
    setText('');
    setFile(undefined);
    clearResult();
  }

  async function run(action) {
    setPending(true);
    setNotice(null);
    try {
      if (!globalThis.crypto?.subtle) throw new Error('Open this page on localhost or HTTPS to use encryption.');
      await action();
    } catch (error) {
      setNotice({ error: true, message: error.name === 'DataError' ? 'Paste or load a valid RSA key exported from the vault.' : error.message });
    } finally {
      setPending(false);
    }
  }

  function updateKey(value) {
    if (encrypting) setPublicKey(value);
    else setPrivateKey(value);
    clearResult();
  }

  async function submit(event) {
    event.preventDefault();
    clearResult();
    await run(async () => {
      if (secret) {
        if ([...secretKey].length < MIN_KEY) throw new Error('Use a secret key of at least ' + MIN_KEY + ' characters.');
        if (encrypting && secretKey !== confirmKey) throw new Error('The two secret keys are different.');
        if (isText) {
          setResult({ text: await (encrypting ? encryptTextWithKey : decryptTextWithKey)(text, secretKey) });
        } else if (encrypting) {
          setResult({ name: file.name + '.brvk', data: await encryptFileWithKey(file, secretKey) });
        } else {
          setResult(await decryptFileWithKey(file, secretKey));
        }
        return;
      }
      if (!key.trim()) throw new Error(encrypting ? 'Enter the recipient public key.' : 'Enter the matching private key.');
      if (isText) {
        const operation = encrypting ? encryptText : decryptText;
        setResult({ text: await operation(text, key) });
      } else if (encrypting) {
        setResult({ name: 'encrypted-file.brvf', data: await encryptFile(file, key) });
      } else {
        setResult(await decryptFile(file, key));
      }
    });
  }

  return <div className="stack">
    <div className="crypto-controls">
      <div className="crypto-choice" role="group" aria-label="Operation">
        <button type="button" aria-pressed={encrypting} disabled={pending}
          onClick={() => { if (!encrypting) select('encrypt', medium); }}><LockKeyhole size={17} /> Encrypt</button>
        <button type="button" aria-pressed={!encrypting} disabled={pending}
          onClick={() => { if (encrypting) select('decrypt', medium); }}><LockKeyholeOpen size={17} /> Decrypt</button>
      </div>
      <div className="crypto-choice" role="group" aria-label="Key type">
        <button type="button" aria-pressed={secret} disabled={pending}
          onClick={() => { if (!secret) select(direction, medium, 'secret'); }}><KeyRound size={17} /> Secret key k</button>
        <button type="button" aria-pressed={!secret} disabled={pending}
          onClick={() => { if (secret) select(direction, medium, 'rsa'); }}><ShieldCheck size={17} /> RSA key pair</button>
      </div>
      <div className="crypto-choice" role="group" aria-label="Input type">
        <button type="button" aria-pressed={isText} disabled={pending}
          onClick={() => { if (!isText) select(direction, 'text'); }}><Type size={17} /> Text</button>
        <button type="button" aria-pressed={!isText} disabled={pending}
          onClick={() => { if (isText) select(direction, 'file'); }}><FileText size={17} /> File</button>
      </div>
    </div>

    {notice && <div className={'notice' + (notice.error ? ' error' : '')} role={notice.error ? 'alert' : 'status'}>{notice.message}</div>}

    <div className="columns">
      <form className="card" onSubmit={submit}>
        <h2 className="card-title"><VerbIcon size={20} aria-hidden="true" /> {encrypting ? 'Encrypt' : 'Decrypt'} {medium}</h2>
        <fieldset className="crypto-fields" disabled={pending}>
          {isText ? <label>{encrypting ? 'Text to encrypt' : 'Encrypted text to decrypt'}
            <textarea rows={6} value={text} required maxLength={encrypting ? 16384 : 32768}
              placeholder={encrypting ? 'Paste or type your text' : secret ? 'Paste the complete BRVK-TEXT-1 value' : 'Paste the complete BRV-TEXT-1 value'}
              onChange={(event) => { setText(event.target.value); clearResult(); }} />
          </label> : <>
            <FilePicker label={encrypting ? 'Choose a file to encrypt' : 'Choose an encrypted ' + (secret ? '.brvk' : '.brvf') + ' file'}
              file={file} accept={encrypting ? undefined : secret ? '.brvk' : '.brvf'} onChange={(value) => { setFile(value); clearResult(); }} />
            <p className="caption">{encrypting ? 'Images, PDFs, Word files, and any other format up to 4 MiB.' : 'Select a ' + (secret ? '.brvk' : '.brvf') + ' file made in this workspace.'}</p>
          </>}
          {secret ? <>
            <label className="login-password-label" htmlFor="secret-key">Secret key (k)</label>
            <div className="login-password-field">
              <input id="secret-key" className="mono" type={showKey ? 'text' : 'password'} value={secretKey} required
                minLength={MIN_KEY} maxLength={256} autoComplete="off" spellCheck={false}
                onChange={(event) => { setSecretKey(event.target.value); clearResult(); }} />
              <button type="button" aria-label={showKey ? 'Hide key' : 'Show key'} title={showKey ? 'Hide key' : 'Show key'}
                onClick={() => setShowKey(!showKey)}>{showKey ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}</button>
            </div>
            {encrypting && <label>Confirm secret key<input className="mono" type={showKey ? 'text' : 'password'} value={confirmKey} required
              maxLength={256} autoComplete="off" spellCheck={false} onChange={(event) => setConfirmKey(event.target.value)} /></label>}
            <p className="caption">At least {MIN_KEY} characters. The same key k is needed to decrypt. It is never sent to the server.</p>
          </> : <>
          <label>{encrypting ? 'RSA public key' : 'RSA private key'}
            <input className="mono" type={encrypting ? 'text' : 'password'} value={key} required
              autoComplete="off" spellCheck={false} maxLength={4096} onChange={(event) => updateKey(event.target.value)} />
          </label>
          <label className="crypto-key-file">Load key from file
            <input type="file" accept=".txt,.key,text/plain" onChange={(event) => {
              const selected = event.target.files[0];
              event.target.value = '';
              if (selected) void run(async () => {
                if (selected.size > 4096) throw new Error('Select a vault key file under 4 KiB.');
                updateKey((await selected.text()).trim());
              });
            }} />
          </label>
          </>}
          <button className="primary"><VerbIcon size={17} /> {encrypting ? 'Encrypt' : 'Decrypt'} {medium}</button>
        </fieldset>
      </form>

      <div className="stack">
        <section className="card">
          <h2 className="card-title"><FileText size={20} aria-hidden="true" /> Result</h2>
          {!result ? <p className="muted">Your {encrypting ? 'encrypted' : 'recovered'} {medium} will appear here.</p> :
            'text' in result ? <>
              <label>{outputLabel}<textarea className="mono" aria-label={outputLabel} readOnly rows={5} value={result.text}
                onFocus={(event) => event.currentTarget.select()} /></label>
              <div className="actions">
                <button type="button" disabled={pending} onClick={() => run(async () => {
                  try {
                    await navigator.clipboard.writeText(result.text);
                    setNotice({ message: 'Copied to clipboard.' });
                  } catch {
                    throw new Error('Clipboard access is unavailable. Select the result and copy it manually.');
                  }
                })}><Clipboard size={17} /> Copy {outputLabel.toLowerCase()}</button>
                {encrypting && <button type="button" disabled={pending} onClick={() => {
                  setDirection('decrypt');
                  setText(result.text);
                  clearResult();
                }}>Use in decrypt</button>}
              </div>
            </> : <>
              <p className="muted">{encrypting ? 'Encrypted file ready to download.' : secret ? 'File recovered with the correct secret key.' : 'File recovered with the matching private key.'}</p>
              <button type="button" onClick={() => download(result.name, result.data)}>
                <ArrowDownToLine size={17} /> {encrypting ? 'Download encrypted file' : 'Download recovered file'}
              </button>
              <p className="caption">{result.name}</p>
            </>}
        </section>
        {secret ? <section className="card">
          <h2 className="card-title"><ShieldCheck size={20} aria-hidden="true" /> How the key k lock works</h2>
          <ol className="crypto-steps">
            <li><strong>Key stretching:</strong> PBKDF2-SHA256, 310,000 rounds, random salt and an app-only pepper turn k into two 256-bit keys.</li>
            <li><strong>BRV mask:</strong> the data is XOR-masked with a keystream from the second key.</li>
            <li><strong>AES-256-GCM:</strong> symmetric encryption that also detects a wrong key or any changed byte.</li>
            <li><strong>BRV shuffle:</strong> the ciphertext bytes are shuffled with a keyed permutation and wrapped in a private BRVK header.</li>
          </ol>
          <p className="caption">Because of the mask, the shuffle, the pepper, and the header, a standard AES tool cannot decrypt the output even with the right key k. Only this app can.</p>
        </section> : <section className="card">
          <h2 className="card-title"><KeyRound size={20} aria-hidden="true" /> RSA key pair</h2>
          <p className="muted">Use existing Vault keys or generate a pair. Save the private key to decrypt after leaving this view.</p>
          <button type="button" disabled={pending} onClick={() => {
            clearResult();
            void run(async () => {
              const pair = await generateKeys();
              setGenerated(pair);
              setPublicKey(pair.publicKey);
              setPrivateKey(pair.privateKey);
              setNotice({ message: 'RSA key pair generated.' });
            });
          }}>Generate RSA key pair</button>
          {generated && <div className="actions">
            <button type="button" onClick={() => download('vault-public.txt', generated.publicKey, 'text/plain')}>Download public key</button>
            <button type="button" onClick={() => download('vault-private.txt', generated.privateKey, 'text/plain')}>Download private key</button>
          </div>}
        </section>}
      </div>
    </div>
  </div>;
}
