<?php

namespace App\Http\Controllers;

use App\Models\User;
use App\Support\AccountActivity;
use App\Support\Totp;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Validation\Rules\Password;
use Illuminate\Validation\ValidationException;
use App\Support\EmailVerification;

class AuthController extends Controller
{
    public function session(Request $request): JsonResponse
    {
        $user = $request->user();
        $pending = $request->session()->get('vault_challenge');

        return response()->json([
            'user' => $user ? [
                'name' => $user->name,
                'email' => $user->email,
                'username' => $user->username,
                'twoFactor' => $user->totp_secret !== null,
                'emailVerified' => $user->email_verified_at !== null,
                'isAdmin' => $user->is_admin === true,
            ] : null,
            'challenge' => !$user && $pending && $pending['expires'] >= time(),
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
        if (RateLimiter::tooManyAttempts($key, 3)) {
            return $this->locked($key);
        }

        $credentials = [$field => $identifier, 'password' => $input['password']];
        $guard = Auth::guard('web');
        if (strlen($input['password']) > 72 || !$guard->validate($credentials)) {
            RateLimiter::hit($key, 300);
            if (RateLimiter::tooManyAttempts($key, 3)) {
                return $this->locked($key);
            }

            throw ValidationException::withMessages(['identifier' => 'The username, email, or password is incorrect.']);
        }

        $user = $guard->getLastAttempted();
        $guard->getProvider()->rehashPasswordIfRequired($user, $credentials);
        RateLimiter::clear($key);

        if ($user->totp_secret !== null) {
            $request->session()->regenerate();
            $request->session()->put('vault_challenge', [
                'user' => $user->id,
                'expires' => time() + 300,
                'password_version' => hash('sha256', $user->password),
            ]);

            return $this->session($request);
        }

        return $this->finishLogin($request, $user);
    }

    public function challenge(Request $request): JsonResponse
    {
        $input = $request->validate(['code' => 'required|string|digits:6']);
        $pending = $request->session()->get('vault_challenge');
        $user = $pending ? User::find($pending['user']) : null;
        if (!$user || $pending['expires'] < time() || !$user->totp_secret ||
            !hash_equals($pending['password_version'], hash('sha256', $user->password))) {
            $request->session()->forget('vault_challenge');
            throw ValidationException::withMessages(['code' => 'This verification expired. Return to sign in.']);
        }

        $key = 'vault-totp:'.$user->id.'|'.$request->ip();
        if (RateLimiter::tooManyAttempts($key, 3)) {
            return $this->locked($key);
        }
        $step = Totp::match($user->totp_secret, $input['code']);
        $accepted = $step !== null && User::whereKey($user->id)
            ->where(function ($query) use ($step) {
                $query->whereNull('totp_last_step')->orWhere('totp_last_step', '<', $step);
            })
            ->where('totp_secret', $user->getRawOriginal('totp_secret'))
            ->update(['totp_last_step' => $step]) === 1;

        if (!$accepted) {
            RateLimiter::hit($key, 300);
            if (RateLimiter::tooManyAttempts($key, 3)) {
                // Three wrong codes: drop the half-finished sign-in so the password must be entered again.
                $request->session()->forget('vault_challenge');
                return $this->locked($key);
            }
            throw ValidationException::withMessages(['code' => 'The code is invalid or has already been used.']);
        }

        RateLimiter::clear($key);

        return $this->finishLogin($request, $user);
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
            'password' => ['required', 'string', 'max:72', 'confirmed', Password::defaults()],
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

        AccountActivity::record($user, 'Account created');
        EmailVerification::send($user);

        return $this->finishLogin($request, $user);
    }

    public function logout(Request $request): JsonResponse
    {
        Auth::logout();
        $request->session()->invalidate();
        $request->session()->regenerateToken();

        return $this->session($request);
    }

    private function finishLogin(Request $request, User $user): JsonResponse
    {
        $request->session()->forget('vault_challenge');
        Auth::login($user);
        $request->session()->regenerate();
        AccountActivity::login($request, $user);

        return $this->session($request);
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
