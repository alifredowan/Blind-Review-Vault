# Blind Review Vault

Blind Review Vault is a secure web app (React, Laravel 12, PostgreSQL) for the cyber security assignment: protected sign-in and an admin dashboard (Part I), and text and file encryption with a hashing feature (Part II).

## Run locally

Requirements are Node.js 20+, PHP 8.2+ with PDO PostgreSQL, Composer, and PostgreSQL. Use a database owned by a dedicated login with no superuser privileges.

From the project root:

```powershell
npm ci
Copy-Item backend/.env.example backend/.env
Set-Location backend
composer install
php artisan key:generate
```

The local configuration targets `127.0.0.1:5432`, database `blind_review_vault`, and the dedicated login `vault_app`. Keep the application database password in `backend/.env`. For a fresh installation, create the database on your PostgreSQL server before running Laravel migrations. Then run:

```powershell
php artisan migrate
php artisan serve --host=127.0.0.1 --port=8000 --no-reload
```

In a second terminal at the project root, run `npm run dev` and open the localhost address printed by Vite. Vite proxies `/api` requests to Laravel. The browser needs localhost or HTTPS for Web Crypto. Run `npm test` for the cryptographic checks and `npm run build` for the production bundle.

## Demo sequence

1. Create an account (username, email, strong password). Scan the QR code with an authenticator app and type the code.
2. Open **Dev mailbox** (bottom right of the sign-in page) and click the confirmation link. Save the 10 **backup codes** that appear.
3. **Dashboard** shows sign-in history (live search), signed-in devices, and account protection.
4. **Encrypt & Decrypt**: encrypt text or any file with a secret key k, then decrypt it with the same k.
5. In **Hash Desk** hash the text `abc` or select a file. Compare against a known SHA-256 digest.
6. Open **Security Lab** and run the SQL injection, XSS, and CSRF attacks to watch each one fail.
7. A new-device email in the Dev mailbox has a **"This wasn't me"** link that signs out every device and blocks the old password.
8. Type a wrong password 3 times in a private window to see the lockout countdown. As admin (`php artisan vault:make-admin you@example.com`), unlock the account and read the **Security log** under Dashboard → Admin.

## Standalone text and file encryption

Open **Encrypt & Decrypt** from the sidebar. Choose **Encrypt** or **Decrypt**, the key type, and **Text** or **File**.

### Secret key k (default)

1. Type a secret key **k** (at least 8 characters) and confirm it.
2. **Text** gives a copyable `BRVK-TEXT-1.` value. **File** encrypts any format (images, PDF, Word, ZIP, binaries, up to 4 MiB) into `name.ext.brvk`.
3. Switch to **Decrypt**, paste the text or choose the `.brvk` file, and type the same k. The original text, or the original file with its original name and exact bytes, comes back. A wrong k, or any changed byte, is rejected and nothing is decrypted.

How it works (`src/secret-crypto.js`):

1. **Key stretching:** PBKDF2-SHA256 with 310,000 rounds turns k, a random 16-byte salt, and an application-only pepper into a 256-bit AES key and a 256-bit BRV-layer key.
2. **BRV mask:** the data is XOR-masked with a keystream made from the BRV-layer key.
3. **AES-256-GCM:** symmetric authenticated encryption with a random 12-byte IV. The BRVK header is bound as additional data.
4. **BRV shuffle:** the ciphertext is byte-shuffled in 256-byte blocks with a keyed Fisher-Yates permutation and wrapped in the private `BRVK` header (magic, version, type, salt, IV).

Because of the pepper, mask, shuffle, and private header, a standard AES or PBKDF2 tool cannot decrypt the output even when given the exact key k. `tests/secret-crypto.test.js` checks this, along with text and binary round trips, wrong keys, and tampering. The key k never leaves the browser.

### RSA key pair

Paste the recipient's Vault public key or choose **Generate RSA key pair**, then encrypt. Decrypt with the matching private key. Text becomes `BRV-TEXT-1` and files become `.brvf`. RSA-OAEP wraps a fresh AES-256-GCM key.

### Hash Desk

**Hash Desk** is a separate page that computes SHA-256 or SHA-512 for text or a file and compares the result with a reference value.

## Account security demo

After `npm install` (adds the `qrcode` package) run `php artisan migrate` once more to add the admin column.

- **Username and password.** New accounts choose a username. Sign in with the username or email.
- **Password rules.** At least 12 characters with an uppercase letter, a lowercase letter, a number, and a symbol. The server also rejects passwords found in known data breaches (Have I Been Pwned range check: only the first 5 characters of the SHA-1 hash leave the server). Passwords are hashed with bcrypt by Laravel. The forms show each rule live.
- **Smooth sign-in.** Sign-in is two steps: password, then a six-digit code in one large box that submits by itself when the sixth digit is typed. A brand-new account (or an older account without an authenticator) sees the QR code right inside that second step, so registration flows straight into authenticator setup without asking for the password again. The vault creates no signed-in session until the code is correct.
- **Email verification.** Registration also sends a signed confirmation link that expires after 60 minutes. After the authenticator step the page waits for the confirmation and moves on by itself once the link is opened (it checks every five seconds).
- **Required authenticator 2FA.** Every account must use an authenticator app (Google Authenticator, Microsoft Authenticator, Authy, ...). Scan the QR code or type the setup key, then confirm a six-digit code. Every later sign-in needs the password and a fresh code. Codes cannot be reused. Changing the password, setting a username, or replacing the authenticator also needs a fresh code. A password reset leaves 2FA in place, so an email account alone cannot take over the vault account.
- **Backup codes.** After 2FA setup the vault shows 10 one-time backup codes (download or copy). If the phone is lost, choose **Lost your phone? Use a backup code** at sign-in. Each code works once; only an HMAC-SHA256 of each code is stored. **Account security → Backup codes → New codes** (password + 2FA code) replaces the set.
- **Lost phone and no codes.** An administrator runs `php artisan vault:reset-2fa user@example.com`. The user signs in and enrolls a new authenticator.
- **Failed sign-in timeout.** Three wrong passwords, or three wrong 2FA codes, lock that account on that IP. Each repeat lock doubles: 60 seconds, then 2, 4, 8, 16 minutes, up to 30 minutes (reset after a successful sign-in or 24 hours). A per-IP limit also blocks an IP for 15 minutes after 20 failures across any accounts. An administrator can unlock an account from the Admin tab or with `php artisan vault:unlock user@example.com`. Each wrong try says how many attempts are left, and the lockout shows a live countdown with the button disabled. Three wrong 2FA codes also cancel the half-finished sign-in. Failed attempts appear in the sign-in history with device and IP.
- **Password change.** **Dashboard → Account security → Change password** needs the current password, a new password that meets the rules, and a 2FA code. Other sessions are signed out.
- **Password recovery.** Choose **Forgot password?** and enter the account email. The reset link is single-use and expires after 30 minutes. Resetting the password signs out every session.
- **Password rules on screen.** A strength bar and a live checklist (length, upper and lower case, number, symbol, does not contain the username) fill in as you type.
- **New-device alert.** A successful sign-in from an unrecognized browser sends an email naming the browser, operating system, IP address, and time, and adds a searchable event. The email has a signed **"This wasn't me"** link (works once, expires in 7 days) that signs out every device, blocks the current password, and emails a reset link. Add a phone number under **Account security** to also get an SMS: set `TWILIO_SID`, `TWILIO_TOKEN`, and `TWILIO_FROM` in `backend/.env` to send real SMS; without them the SMS text appears in the Dev mailbox.
- **Signed-in devices.** The Dashboard lists every browser that is signed in right now (for example "Chrome on Windows" or "Chrome on Android"), with IP address and last activity, and marks **This device**. **Sign out** ends that device's session on the server immediately; **Sign out all other devices** ends all but the current one. The browser only ever sees a SHA-256 hash of each session id.
- **Sign-in history and live search.** The history table shows each event with its device and IP, failed attempts in red. Search by event, device, or IP; results update as you type (the admin account search works the same way).
- **Admin dashboard.** Make an account an administrator with `php artisan vault:make-admin user@example.com` (add `--revoke` to remove it). Administrators get an **Admin** tab on the Dashboard that searches all accounts by name, username, or email and shows email-verification, 2FA, lock status, and last sign-in. **Unlock** clears a lockout; **Disable** signs the account out everywhere and blocks sign-in until **Enable**. The **Security log** below searches every account's events (sign-ins, failures, lockouts, blocked CSRF requests, Security Lab attempts) by event, account, device, or IP, with an **Alerts only** filter. The API checks the admin flag on every request.
- **Dev mailbox.** With `APP_ENV=local` every email (and SMS without Twilio) is also kept in a **Dev mailbox** page, so an examiner can open verification, reset, and alert links without SMTP. It answers only requests from this computer (127.0.0.1) and is off in production (`DEV_MAILBOX=false`).
- **Email delivery.** `MAIL_MAILER=log` writes verification links, reset links, and alerts to `backend/storage/logs/laravel.log`. For real inbox delivery set `MAIL_MAILER=smtp` and fill in the SMTP values in `backend/.env` (see the Gmail example in `.env.example`), set `FRONTEND_URL` to the user-facing origin, and restart Laravel.
- **Session hardening.** Session and device cookies are HttpOnly and SameSite=Lax, and become Secure automatically when the site is served over HTTPS (HSTS is sent too). The session id is regenerated at sign-in. Sessions expire after 15 minutes without a request (`SESSION_LIFETIME=15`), and the browser signs out after 15 minutes without mouse, keyboard, or touch input, with a 60-second warning. Every API input is validated on the server.
- **Request protection.** Laravel binds every query value as a parameter (SQL injection), requires CSRF tokens for writes, and serves JSON with restrictive security headers. React renders user text as text (XSS). All authentication routes are rate-limited. The **Security Lab** page demonstrates each protection live: a SQL injection payload matches 0 accounts because it is a bound parameter, an XSS payload is shown as plain text and its trap script never runs, and a request with a forged CSRF token gets HTTP 419.

## Format and security model

In RSA mode, the encrypted text and .brvf files use a versioned JSON envelope containing a 12-byte IV, wrapped key, and authenticated ciphertext. The payload contains a four-byte metadata length, JSON metadata such as the original file name, and the attachment bytes. RSA-OAEP with SHA-256 and a 2,048-bit RSA key wraps a fresh 256-bit AES key. AES-GCM encrypts the payload and authenticates a format label. A valid private key and a compatible decoder can open the format.

Registration uses Laravel password hashing (bcrypt), and login uses a server-side PostgreSQL session with an HttpOnly cookie. State-changing requests require a CSRF token, and authentication attempts are rate-limited. Sign-out invalidates the session and clears the workspace from the browser view. Encryption and decryption happen in the browser; keys and plaintext never reach the server. Use a trusted channel to distribute the recipient public key and keep the private key out of shared storage. Exported private keys are unencrypted demo files.


The app is a coursework demonstration. It does not authenticate public-key ownership. Files stay in memory and are limited to 4 MiB. Production deployment would require HTTPS, `APP_ENV=production`, real SMTP, and trusted frontend delivery.
