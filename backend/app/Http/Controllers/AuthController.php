<?php

namespace App\Http\Controllers;

use App\Models\User;
use App\Support\AccountActivity;
use App\Support\EmailVerification;
use App\Support\Totp;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Validation\Rules\Password;
use Illuminate\Validation\ValidationException;

class AuthController extends Controller
{
    private const MAX_ATTEMPTS = 3;
    private const LOCK_SECONDS = 300;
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
            ] : null,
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
        $attemptScope = $accountId ? 'account:'.$accountId : 'identifier:'.$identifier;
        $key = 'vault-password:'.hash('sha256', $attemptScope.'|'.$request->ip());
        if (RateLimiter::tooManyAttempts($key, self::MAX_ATTEMPTS)) {
            return $this->locked($key);
        }

        $credentials = [$field => $identifier, 'password' => $input['password']];
        $guard = Auth::guard('web');
        if (strlen($input['password']) > 72 || !$guard->validate($credentials)) {
            RateLimiter::hit($key, self::LOCK_SECONDS);
            if ($accountId) {
                AccountActivity::record($accountId, 'Failed sign-in: wrong password', $request);
            }

            return $this->failed($key, 'identifier', 'The username, email, or password is incorrect.');
        }

        $user = $guard->getLastAttempted();
        $guard->getProvider()->rehashPasswordIfRequired($user, $credentials);
        RateLimiter::clear($key);

        return $this->startChallenge($request, $user);
    }

    public function challenge(Request $request): JsonResponse
    {
        $input = $request->validate(['code' => 'required|string|digits:6']);
        $pending = $this->pending($request);
        $user = $pending ? User::find($pending['user']) : null;
        if (!$user || !hash_equals($pending['password_version'], hash('sha256', $user->password)) ||
            (!isset($pending['setup']) && !$user->totp_secret)) {
            $request->session()->forget('vault_challenge');
            throw ValidationException::withMessages(['code' => 'This verification expired. Return to sign in.']);
        }

        $key = 'vault-totp:'.$user->id.'|'.$request->ip();
        if (RateLimiter::tooManyAttempts($key, self::MAX_ATTEMPTS)) {
            return $this->locked($key);
        }

        if (isset($pending['setup'])) {
            // Enrolment: the code proves the authenticator app holds the new secret.
            $step = Totp::match($pending['setup'], $input['code']);
            $accepted = $step !== null && User::whereKey($user->id)->whereNull('totp_secret')->update([
                'totp_secret' => encrypt($pending['setup'], false),
                'totp_last_step' => $step,
            ]) === 1;
        } else {
            $step = Totp::match($user->totp_secret, $input['code']);
            $accepted = $step !== null && User::whereKey($user->id)
                ->where(function ($query) use ($step) {
                    $query->whereNull('totp_last_step')->orWhere('totp_last_step', '<', $step);
                })
                ->where('totp_secret', $user->getRawOriginal('totp_secret'))
                ->update(['totp_last_step' => $step]) === 1;
        }

        if (!$accepted) {
            RateLimiter::hit($key, self::LOCK_SECONDS);
            AccountActivity::record($user, 'Failed sign-in: wrong 2FA code', $request);
            if (RateLimiter::tooManyAttempts($key, self::MAX_ATTEMPTS)) {
                // Three wrong codes: drop the half-finished sign-in so the password must be entered again.
                $request->session()->forget('vault_challenge');

                return $this->locked($key);
            }

            return $this->failed($key, 'code', 'The code is invalid or has already been used.');
        }

        RateLimiter::clear($key);
        if (isset($pending['setup'])) {
            AccountActivity::record($user, 'Two-factor authentication enabled', $request);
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

    private function failed(string $key, string $field, string $message): JsonResponse
    {
        if (RateLimiter::tooManyAttempts($key, self::MAX_ATTEMPTS)) {
            return $this->locked($key);
        }
        $left = RateLimiter::retriesLeft($key, self::MAX_ATTEMPTS);
        $text = $message.' '.$left.' attempt'.($left === 1 ? '' : 's').' left.';

        return response()->json([
            'message' => $text,
            'errors' => [$field => [$text]],
            'attemptsLeft' => $left,
        ], 422);
    }

    private function locked(string $key): JsonResponse
    {
        $seconds = max(1, RateLimiter::availableIn($key));

        return response()->json([
            'message' => 'Too many attempts. Try again in '.$seconds.' seconds.',
            'retryAfter' => $seconds,
        ], 429)->header('Retry-After', (string) $seconds);
    }
}
