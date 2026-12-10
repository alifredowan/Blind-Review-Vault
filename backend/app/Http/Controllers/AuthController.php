<?php

namespace App\Http\Controllers;

use App\Models\User;
use App\Support\AccountActivity;
use App\Support\BackupCodes;
use App\Support\DevMailbox;
use App\Support\LoginThrottle;
use App\Support\EmailVerification;
use App\Support\Totp;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Validation\Rules\Password;
use Illuminate\Validation\ValidationException;

class AuthController extends Controller
{
    private const ISSUER = 'Blind Review Vault';

    public function session(Request $request): JsonResponse
    {
        $user = $request->user();
        $pending = $this->pending($request);

        return response()->json([
            'user' => $user ? [
                'name' => $user->name,
                'email' => $user->email,
                'username' => $user->username,
                'twoFactor' => $user->totp_secret !== null,
                'emailVerified' => $user->email_verified_at !== null,
                'isAdmin' => $user->is_admin === true,
                'phone' => $user->phone,
                'backupCodesLeft' => BackupCodes::remaining($user),
            ] : null,
            // New backup codes are shown once, until the user confirms they saved them.
            'backupCodes' => $user ? $request->session()->get('vault_backup_codes') : null,
            'devMailbox' => DevMailbox::readable($request),
            'challenge' => !$user && $pending !== null,
            // First sign-in without an authenticator: the QR code is shown inside the sign-in flow.
            'setup' => !$user && isset($pending['setup']) ? [
                'secret' => $pending['setup'],
                'uri' => $this->otpauthUri($pending['label'], $pending['setup']),
            ] : null,
            'csrfToken' => $request->session()->token(),
        ])->header('Cache-Control', 'no-store');
    }

    public function login(Request $request): JsonResponse
    {
        if ($request->user()) {
            return $this->session($request);
        }

        $input = $request->validate([
            'identifier' => 'required|string|max:254',
            'password' => 'required|string|max:72',
        ]);

        $identifier = strtolower(trim($input['identifier']));
        $field = str_contains($identifier, '@') ? 'email' : 'username';
        $accountId = User::where($field, $identifier)->value('id');
        $key = LoginThrottle::key('password', $accountId, $identifier, $request->ip());
        if ($wait = LoginThrottle::lockedFor($key, $request->ip())) {
            return $this->locked($wait);
        }

        $credentials = [$field => $identifier, 'password' => $input['password']];
        $guard = Auth::guard('web');
        if (strlen($input['password']) > 72 || !$guard->validate($credentials)) {
            $result = LoginThrottle::failure($key, $request->ip(), $accountId);
            if ($accountId) {
                AccountActivity::record($accountId, 'Failed sign-in: wrong password', $request);
                if ($result['locked']) {
                    AccountActivity::record($accountId, 'Account locked for '.self::duration($result['locked']), $request);
                }
            }

            return $this->failed($result, 'identifier', 'The username, email, or password is incorrect.');
        }

        $user = $guard->getLastAttempted();
        $guard->getProvider()->rehashPasswordIfRequired($user, $credentials);
        LoginThrottle::success($key);
        if ($user->disabled_at !== null) {
            AccountActivity::record($user, 'Blocked sign-in: account disabled', $request);

            return response()->json(['message' => 'This account is disabled. Contact the administrator.'], 403);
        }

        return $this->startChallenge($request, $user);
    }

    public function challenge(Request $request): JsonResponse
    {
        // A 6-digit authenticator code, or a one-time backup code such as "k7mp-2xqd".
        $input = $request->validate(['code' => 'required|string|max:20']);
        $pending = $this->pending($request);
        $user = $pending ? User::find($pending['user']) : null;
        if (!$user || !hash_equals($pending['password_version'], hash('sha256', $user->password)) ||
            (!isset($pending['setup']) && !$user->totp_secret)) {
            $request->session()->forget('vault_challenge');
            throw ValidationException::withMessages(['code' => 'This verification expired. Return to sign in.']);
        }

        $key = LoginThrottle::key('totp', $user->id, '', $request->ip());
        if ($wait = LoginThrottle::lockedFor($key, $request->ip())) {
            return $this->locked($wait);
        }

        $usedBackup = false;
        $code = trim($input['code']);
        if (!isset($pending['setup']) && !ctype_digit($code) && BackupCodes::looksLike($code)) {
            $accepted = $usedBackup = BackupCodes::consume($user, $code);
        } elseif (!preg_match('/\A\d{6}\z/', $code)) {
            $accepted = false;
        } elseif (isset($pending['setup'])) {
            // Enrolment: the code proves the authenticator app holds the new secret.
            $step = Totp::match($pending['setup'], $code);
            $accepted = $step !== null && User::whereKey($user->id)->whereNull('totp_secret')->update([
                'totp_secret' => encrypt($pending['setup'], false),
                'totp_last_step' => $step,
            ]) === 1;
        } else {
            $step = Totp::match($user->totp_secret, $code);
            $accepted = $step !== null && User::whereKey($user->id)
                ->where(function ($query) use ($step) {
                    $query->whereNull('totp_last_step')->orWhere('totp_last_step', '<', $step);
                })
                ->where('totp_secret', $user->getRawOriginal('totp_secret'))
                ->update(['totp_last_step' => $step]) === 1;
        }

        if (!$accepted) {
            $result = LoginThrottle::failure($key, $request->ip(), $user->id);
            AccountActivity::record($user, 'Failed sign-in: wrong 2FA code', $request);
            if ($result['locked']) {
                // Three wrong codes: drop the half-finished sign-in so the password must be entered again.
                $request->session()->forget('vault_challenge');
                AccountActivity::record($user, 'Account locked for '.self::duration($result['locked']), $request);
            }

            return $this->failed($result, 'code', 'The code is invalid or has already been used.');
        }

        LoginThrottle::success($key);
        if ($user->fresh()->disabled_at !== null) {
            $request->session()->forget('vault_challenge');

            return response()->json(['message' => 'This account is disabled. Contact the administrator.'], 403);
        }
        if (isset($pending['setup'])) {
            AccountActivity::record($user, 'Two-factor authentication enabled', $request);
            $request->session()->put('vault_backup_codes', BackupCodes::generate($user));
        }
        if ($usedBackup) {
            AccountActivity::record($user, 'Signed in with a backup code ('.BackupCodes::remaining($user->fresh()).' left)', $request);
        }

        return $this->finishLogin($request, $user->fresh());
    }

    public function cancelChallenge(Request $request): JsonResponse
    {
        $request->session()->forget('vault_challenge');

        return $this->session($request);
    }

    public function register(Request $request): JsonResponse
    {
        if ($request->user()) {
            return response()->json(['message' => 'Sign out before creating another account.'], 409);
        }

        $input = $request->validate([
            'name' => 'required|string|max:100',
            'username' => ['required', 'string', 'min:3', 'max:32', 'regex:/\A[a-zA-Z0-9_]+\z/'],
            'email' => 'required|string|email|max:254',
            'password' => ['required', 'string', 'max:72', 'confirmed', Password::defaults(),
                self::notContaining($request->input('username'), 'username')],
        ]);

        if (strlen($input['password']) > 72) {
            throw ValidationException::withMessages(['password' => 'Use a password of at most 72 bytes.']);
        }

        try {
            $user = User::create([
                'name' => $input['name'],
                'username' => strtolower($input['username']),
                'email' => strtolower($input['email']),
                'password' => $input['password'],
            ]);
        } catch (UniqueConstraintViolationException) {
            throw ValidationException::withMessages(['username' => 'This username or email address is unavailable.']);
        }

        AccountActivity::record($user, 'Account created', $request);
        EmailVerification::send($user);

        // Straight into authenticator setup, like a normal sign-in.
        return $this->startChallenge($request, $user);
    }

    public function logout(Request $request): JsonResponse
    {
        Auth::logout();
        $request->session()->invalidate();
        $request->session()->regenerateToken();

        return $this->session($request);
    }

    /** Validation rule: the password must not contain the given value (case-insensitive). */
    public static function notContaining(mixed $value, string $label): \Closure
    {
        return function (string $attribute, mixed $password, \Closure $fail) use ($value, $label) {
            if (is_string($value) && strlen($value) >= 3 && is_string($password) &&
                str_contains(strtolower($password), strtolower($value))) {
                $fail('The password must not contain your '.$label.'.');
            }
        };
    }

    private function startChallenge(Request $request, User $user): JsonResponse
    {
        $request->session()->regenerate();
        $challenge = [
            'user' => $user->id,
            'expires' => time() + 600,
            'password_version' => hash('sha256', $user->password),
        ];
        if ($user->totp_secret === null) {
            $challenge['setup'] = Totp::secret();
            $challenge['label'] = $user->username ?? $user->email;
        }
        $request->session()->put('vault_challenge', $challenge);

        return $this->session($request);
    }

    private function pending(Request $request): ?array
    {
        $pending = $request->session()->get('vault_challenge');

        return is_array($pending) && $pending['expires'] >= time() ? $pending : null;
    }

    private function otpauthUri(string $label, string $secret): string
    {
        return 'otpauth://totp/'.rawurlencode(self::ISSUER).':'.rawurlencode($label).'?'.http_build_query([
            'secret' => $secret,
            'issuer' => self::ISSUER,
            'algorithm' => 'SHA1',
            'digits' => 6,
            'period' => 30,
        ], '', '&', PHP_QUERY_RFC3986);
    }

    private function finishLogin(Request $request, User $user): JsonResponse
    {
        $request->session()->forget('vault_challenge');
        Auth::login($user);
        $request->session()->regenerate();
        AccountActivity::login($request, $user);

        return $this->session($request);
    }

    /** @param array{locked:int,left:int} $result */
    private function failed(array $result, string $field, string $message): JsonResponse
    {
        if ($result['locked']) {
            return $this->locked($result['locked']);
        }
        $left = $result['left'];
        $text = $message.' '.$left.' attempt'.($left === 1 ? '' : 's').' left.';

        return response()->json([
            'message' => $text,
            'errors' => [$field => [$text]],
            'attemptsLeft' => $left,
        ], 422);
    }

    private function locked(int $seconds): JsonResponse
    {
        $seconds = max(1, $seconds);

        return response()->json([
            'message' => 'Too many attempts. Try again in '.self::duration($seconds).'.',
            'retryAfter' => $seconds,
        ], 429)->header('Retry-After', (string) $seconds);
    }

    private static function duration(int $seconds): string
    {
        if ($seconds < 120) {
            return $seconds.' seconds';
        }

        return (int) ceil($seconds / 60).' minutes';
    }
}
