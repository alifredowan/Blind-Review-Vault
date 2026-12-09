# Blind Review Vault

Blind Review Vault demonstrates anonymous coursework handoff with React, Laravel 12, and PostgreSQL. The reviewer sees a submission ID, written response, and optional attachment after opening the package.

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

1. Create an account with a username, email, and password. The Dashboard opens after sign-in. Search **Account activity** for an event such as sign-in, then open Student Desk and choose **Load sample** and **Seal submission**.
2. Download the .brv package or choose **Store in vault** and copy the retrieval receipt.
3. Open Reviewer Desk. Import the .brv file or retrieve the stored envelope using the receipt. The sample demo already has the matching private key in memory.
4. Choose **Open submission** and download its attachment. For a two-browser demo, export the private key from the reviewer desk before refreshing the browser and paste it in the reviewer browser only.
5. In Hash Desk hash the text `abc` or select a file. Compare against a known SHA-256 digest.
6. Run Evaluation Lab. Try the valid, wrong-panel, and altered packages in Reviewer Desk. Export the measured results as JSON.

## Standalone text and file encryption

Open **Encrypt & Decrypt** from the sidebar. Choose **Text** to produce a copyable BRV-TEXT-1 value or **File** to download an encrypted .brvf file. This workspace runs entirely in the browser. Text is limited to 16 KiB and input files to 4 MiB.

1. Paste the recipient's Vault public key or choose **Generate RSA key pair**. Save the generated private key before leaving the page.
2. Encrypt your text or file. Copy the complete encrypted text or download the .brvf file.
3. Switch to **Decrypt**, paste the encrypted text or upload the file, and provide the matching private key. Decrypted files download with their original filename.
4. For SHA-256 fingerprints, open the separate **Hash Desk**.

Standalone text and file envelopes use distinct app-specific format markers and authenticated contexts. A generic RSA tool cannot open them with its ordinary RSA operation. A compatible decoder with the format specification and the correct private key can decrypt them.

## Account security demo

After `npm install` (adds the `qrcode` package) run `php artisan migrate` once more to add the admin column.

- **Username and password.** New accounts choose a username. Sign in with the username or email.
- **Password rules.** At least 12 characters with an uppercase letter, a lowercase letter, a number, and a symbol. The server also rejects passwords found in known data breaches (Have I Been Pwned range check: only the first 5 characters of the SHA-1 hash leave the server). Passwords are hashed with bcrypt by Laravel. The forms show each rule live.
- **Email verification.** Registration sends a signed confirmation link that expires after 60 minutes. Until the email is confirmed the account can only resend the link or sign out.
- **Required authenticator 2FA.** Every account must set up an authenticator app (Google Authenticator, Microsoft Authenticator, Authy, ...) before it can use the vault. Scan the QR code or type the setup key, then confirm a six-digit code. Every later sign-in needs the password and a fresh code. Codes cannot be reused. Changing the password, setting a username, or replacing the authenticator also needs a fresh code. A password reset leaves 2FA in place, so an email account alone cannot take over the vault account.
- **Lost phone.** An administrator runs `php artisan vault:reset-2fa user@example.com`. The user signs in and enrolls a new authenticator.
- **Failed sign-in timeout.** Three wrong passwords, or three wrong 2FA codes, block that account and IP for five minutes. Three wrong 2FA codes also cancel the half-finished sign-in. The response shows the remaining time.
- **Password change.** **Dashboard → Account security → Change password** needs the current password, a new password that meets the rules, and a 2FA code. Other sessions are signed out.
- **Password recovery.** Choose **Forgot password?** and enter the account email. The reset link is single-use and expires after 30 minutes. Resetting the password signs out every session.
- **New-device alert.** A successful sign-in from an unrecognized browser sends an email and adds a searchable event.
- **Admin dashboard.** Make an account an administrator with `php artisan vault:make-admin user@example.com` (add `--revoke` to remove it). Administrators get an **Admin** tab on the Dashboard that searches all accounts by name, username, or email and shows email-verification, 2FA, and last sign-in status. The API checks the admin flag on every request.
- **Email delivery.** `MAIL_MAILER=log` writes verification links, reset links, and alerts to `backend/storage/logs/laravel.log`. For real inbox delivery set `MAIL_MAILER=smtp` and fill in the SMTP values in `backend/.env` (see the Gmail example in `.env.example`), set `FRONTEND_URL` to the user-facing origin, and restart Laravel.
- **Request protection.** Laravel binds every query value as a parameter (SQL injection), requires CSRF tokens for writes, and serves JSON with restrictive security headers. React renders user text as text (XSS). All authentication routes are rate-limited.

## Format and security model

The .brv format is a versioned JSON envelope containing a 12-byte IV, wrapped key, and authenticated ciphertext. The payload contains a four-byte metadata length, JSON with the submission ID, response, and attachment name, and the attachment bytes. RSA-OAEP with SHA-256 and a 2,048-bit RSA key wraps a fresh 256-bit AES key. AES-GCM encrypts the payload and authenticates a format label. A valid private key and a compatible decoder can open the format.

Laravel requires an authenticated account for package API requests. Registration uses Laravel password hashing, and login uses a server-side PostgreSQL session with an HttpOnly cookie. State-changing requests require a CSRF token, and authentication attempts are rate-limited. Sign-out invalidates the session and clears the workspace from the browser view. Laravel also validates and rate-limits package writes and reads. PostgreSQL stores a JSONB envelope, creation time, and SHA-256 digest of the random 256-bit retrieval receipt. A signed-in user with the receipt can retrieve ciphertext. The receipt travels in the Authorization header for retrieval. Use a trusted channel to distribute the recipient public key and keep the private key out of shared storage. Exported private keys are unencrypted demo files.

The app provides a coursework demonstration. It does not verify authorship, scrub identifying document metadata, hide network metadata, or authenticate public-key ownership. Accounts grant workspace access. A matching panel key still controls which submissions a reviewer can open. The demo has no automated retention policy. Attachment data stays in memory and is limited to 4 MiB. Production deployment would require HTTPS, trusted frontend delivery, and a retention policy.
