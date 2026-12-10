<?php

namespace App\Http\Controllers;

use App\Models\User;
use App\Support\AccountActivity;
use App\Support\BackupCodes;
use App\Support\DeviceName;
use App\Support\EmailVerification;
use App\Support\Totp;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Password;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\Str;
use Illuminate\Validation\Rules\Password as PasswordRule;
use Illuminate\Validation\ValidationException;

class AccountController extends Controller
{
    public function activity(Request $request): JsonResponse
    {
        $input = $request->validate(['q' => 'nullable|string|max:64']);
        $filter = trim($input['q'] ?? '');
        $query = DB::table('account_activity')->where('user_id', $request->user()->id);
        if ($filter !== '') {
            // Bound parameters only: the search text never becomes part of the SQL.
            $query->where(function ($where) use ($filter) {
                foreach (['event', 'device', 'ip'] as $column) {
                    $where->orWhereRaw('position(lower(?) in lower(coalesce('.$column.', \'\'))) > 0', [$filter]);
                }
            });
        }

        return response()->json([
            'activity' => $query->orderByDesc('id')->limit(30)->get(['id', 'event', 'device', 'ip', 'created_at']),
        ])->header('Cache-Control', 'no-store');
    }

    public function username(Request $request): JsonResponse
    {
        $user = $request->user();
        $this->checkPassword($request, $user);
        $this->checkCode($request, $user);
        $input = $request->validate([
            'username' => ['required', 'string', 'min:3', 'max:32', 'regex:/\A[a-zA-Z0-9_]+\z/'],
        ]);

        try {
            $updated = User::whereKey($user->id)->whereNull('username')
                ->update(['username' => strtolower($input['username'])]);
        } catch (UniqueConstraintViolationException) {
            throw ValidationException::withMessages(['username' => 'This username is unavailable.']);
        }
        abort_unless($updated === 1, 409, 'A username has already been set.');
        AccountActivity::record($user, 'Username set');

        return response()->json(['username' => strtolower($input['username'])]);
    }

    public function password(Request $request): JsonResponse
    {
        $user = $request->user();
        $this->checkPassword($request, $user);
        $input = $request->validate([
            'new_password' => ['required', 'string', 'max:72', 'confirmed', 'different:password', PasswordRule::defaults(),
                AuthController::notContaining($user->username, 'username')],
        ]);
        $this->checkCode($request, $user);

        if (strlen($input['new_password']) > 72) {
            throw ValidationException::withMessages(['new_password' => 'Use a password of at most 72 bytes.']);
        }

        DB::transaction(function () use ($request, $user, $input) {
            $updated = User::whereKey($user->id)->where('password', $user->password)->update([
                'password' => Hash::make($input['new_password']),
                'remember_token' => Str::random(60),
            ]);
            abort_unless($updated === 1, 409, 'Your account password changed. Refresh and try again.');
            Password::deleteToken($user);
            $this->revokeOtherSessions($request, $user);
            AccountActivity::record($user, 'Password changed');
        });

        $request->session()->regenerate();

        return response()->json(['message' => 'Password updated.']);
    }

    public function setup(Request $request): JsonResponse
    {
        $user = $request->user();
        $this->checkPassword($request, $user);
        abort_if($user->totp_secret !== null, 409, 'Two-factor authentication is already enabled.');

        $secret = Totp::secret();
        $request->session()->put('vault_totp_setup', ['secret' => $secret, 'expires' => time() + 600]);

        $issuer = 'Blind Review Vault';
        $label = rawurlencode($issuer).':'.rawurlencode($user->username ?? $user->email);
        $uri = 'otpauth://totp/'.$label.'?'.http_build_query([
            'secret' => $secret,
            'issuer' => $issuer,
            'algorithm' => 'SHA1',
            'digits' => 6,
            'period' => 30,
        ], '', '&', PHP_QUERY_RFC3986);

        return response()->json(['secret' => $secret, 'uri' => $uri])->header('Cache-Control', 'no-store');
    }

    public function enable(Request $request): JsonResponse
    {
        $input = $request->validate(['code' => 'required|string|digits:6']);
        $user = $request->user();
        $setup = $request->session()->get('vault_totp_setup');
        $step = $setup && $setup['expires'] >= time() ? Totp::match($setup['secret'], $input['code']) : null;

        if ($step === null) {
            throw ValidationException::withMessages(['code' => 'The code is invalid or setup has expired.']);
        }

        $updated = User::whereKey($user->id)->whereNull('totp_secret')->update([
            'totp_secret' => encrypt($setup['secret'], false),
            'totp_last_step' => $step,
        ]);
        abort_unless($updated === 1, 409, 'Two-factor authentication is already enabled.');
        $request->session()->forget('vault_totp_setup');
        $this->revokeOtherSessions($request, $user);
        AccountActivity::record($user, 'Two-factor authentication enabled');
        $request->session()->put('vault_backup_codes', BackupCodes::generate($user));

        return response()->json(['twoFactor' => true]);
    }

    public function replace(Request $request): JsonResponse
    {
        // Authenticator 2FA is required for every account. Removing the current
        // authenticator immediately sends the user back to the setup step.
        $user = $request->user();
        $this->checkPassword($request, $user);
        $this->checkCode($request, $user);

        $user->forceFill(['totp_secret' => null, 'totp_last_step' => null, 'backup_codes' => null])->save();
        $this->revokeOtherSessions($request, $user);
        AccountActivity::record($user, 'Authenticator removed');

        return response()->json(['twoFactor' => false]);
    }

    /** New set of backup codes. The old ones stop working. Needs the password and a fresh authenticator code. */
    public function newBackupCodes(Request $request): JsonResponse
    {
        $user = $request->user();
        $this->checkPassword($request, $user);
        $this->checkCode($request, $user);

        $codes = BackupCodes::generate($user);
        $request->session()->put('vault_backup_codes', $codes);
        AccountActivity::record($user, 'New backup codes created');

        return response()->json(['backupCodes' => $codes])->header('Cache-Control', 'no-store');
    }

    /** The user saved the codes: stop showing them. */
    public function savedBackupCodes(Request $request): JsonResponse
    {
        $request->session()->forget('vault_backup_codes');

        return response()->json(['message' => 'Backup codes hidden.']);
    }

    /** Phone number for SMS sign-in alerts (international format, e.g. +8801712345678). Empty removes it. */
    public function phone(Request $request): JsonResponse
    {
        $user = $request->user();
        $input = $request->validate(['phone' => ['nullable', 'string', 'regex:/\A\+[1-9][0-9]{7,14}\z/']],
            ['phone.regex' => 'Use international format, for example +8801712345678.']);
        $this->checkPassword($request, $user);
        $this->checkCode($request, $user);

        $phone = $input['phone'] ?? null;
        $user->forceFill(['phone' => $phone ?: null])->save();
        AccountActivity::record($user, $phone ? 'SMS alert number set' : 'SMS alert number removed');

        return response()->json(['phone' => $user->phone]);
    }

    public function verifyEmail(Request $request, string $id, string $hash)
    {
        $user = User::find($id);
        $target = rtrim(config('app.frontend_url'), '/').'/';
        if (!$user || !hash_equals(sha1($user->email), $hash)) {
            return redirect($target.'?verified=0');
        }

        if ($user->email_verified_at === null) {
            $user->forceFill(['email_verified_at' => now()])->save();
            AccountActivity::record($user, 'Email verified');
        }

        return redirect($target.'?verified=1');
    }

    public function resendVerification(Request $request): JsonResponse
    {
        $user = $request->user();
        if ($user->email_verified_at === null) {
            EmailVerification::send($user);
        }

        return response()->json(['message' => 'A new confirmation link was sent to '.$user->email.'.']);
    }

    public function devices(Request $request): JsonResponse
    {
        $input = $request->validate(['q' => 'nullable|string|max:64']);
        $filter = strtolower(trim($input['q'] ?? ''));
        $current = $request->session()->getId();
        $lifetime = (int) config('session.lifetime') * 60;

        $devices = DB::table('sessions')->where('user_id', $request->user()->id)
            ->where('last_activity', '>=', time() - $lifetime)
            ->orderByDesc('last_activity')->get(['id', 'ip_address', 'user_agent', 'last_activity'])
            ->map(fn ($row) => [
                // The real session id stays on the server; the browser only sees its hash.
                'key' => hash('sha256', $row->id),
                'label' => DeviceName::from($row->user_agent),
                'ip' => $row->ip_address,
                'lastActive' => date(DATE_ATOM, (int) $row->last_activity),
                'current' => hash_equals($row->id, $current),
            ])
            ->filter(fn ($device) => $filter === '' || str_contains(strtolower($device['label'].' '.$device['ip']), $filter))
            ->values();

        return response()->json(['devices' => $devices])->header('Cache-Control', 'no-store');
    }

    public function signOutDevice(Request $request): JsonResponse
    {
        $input = $request->validate(['key' => 'required|string|size:64']);
        $user = $request->user();
        $current = $request->session()->getId();
        abort_if(hash_equals(hash('sha256', $current), $input['key']), 422, 'Use Sign out to end this session.');

        $target = DB::table('sessions')->where('user_id', $user->id)->pluck('id')
            ->first(fn ($id) => hash_equals(hash('sha256', $id), $input['key']));
        abort_unless($target !== null, 404, 'That device is already signed out.');

        DB::table('sessions')->where('user_id', $user->id)->where('id', $target)->delete();
        AccountActivity::record($user, 'Signed out another device');

        return response()->json(['message' => 'The device was signed out.']);
    }

    public function signOutOthers(Request $request): JsonResponse
    {
        $user = $request->user();
        $this->revokeOtherSessions($request, $user);
        AccountActivity::record($user, 'Signed out all other devices');

        return response()->json(['message' => 'All other devices were signed out.']);
    }

    private function checkCode(Request $request, User $user): void
    {
        // A fresh authenticator code is required for sensitive changes, and cannot be replayed.
        $input = $request->validate(['code' => 'required|string|digits:6']);
        $key = 'vault-totp-confirm:'.$user->id;
        if (RateLimiter::tooManyAttempts($key, 3)) {
            throw ValidationException::withMessages(['code' => 'Too many wrong codes. Try again in '.RateLimiter::availableIn($key).' seconds.']);
        }

        $step = $user->totp_secret ? Totp::match($user->totp_secret, $input['code']) : null;
        $accepted = $step !== null && User::whereKey($user->id)
            ->where(fn ($query) => $query->whereNull('totp_last_step')->orWhere('totp_last_step', '<', $step))
            ->update(['totp_last_step' => $step]) === 1;
        if (!$accepted) {
            RateLimiter::hit($key, 300);
            throw ValidationException::withMessages(['code' => 'Enter a fresh code from your authenticator app.']);
        }
        RateLimiter::clear($key);
    }

    private function checkPassword(Request $request, User $user): void
    {
        $input = $request->validate(['password' => 'required|string|max:72']);
        if (strlen($input['password']) > 72 || !Hash::check($input['password'], $user->password)) {
            throw ValidationException::withMessages(['password' => 'The current password is incorrect.']);
        }
    }

    private function revokeOtherSessions(Request $request, User $user): void
    {
        DB::table('sessions')->where('user_id', $user->id)
            ->where('id', '!=', $request->session()->getId())->delete();
    }
}
