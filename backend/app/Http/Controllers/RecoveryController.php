<?php

namespace App\Http\Controllers;

use App\Models\User;
use App\Support\AccountActivity;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Password;
use Illuminate\Support\Str;
use Illuminate\Validation\Rules\Password as PasswordRule;
use Illuminate\Validation\ValidationException;
use Throwable;

class RecoveryController extends Controller
{
    public function send(Request $request): JsonResponse
    {
        $input = $request->validate(['email' => 'required|string|email|max:254']);
        try {
            Password::sendResetLink(['email' => strtolower($input['email'])], self::mailResetLink(...));
        } catch (Throwable $exception) {
            report($exception);
        }

        return response()->json(['message' => 'If the account exists, a password reset link has been requested.']);
    }

    public static function mailResetLink(User $user, string $token): void
    {
        $url = rtrim(config('app.frontend_url'), '/').'/?'.http_build_query([
            'reset' => $token,
            'email' => $user->email,
        ], '', '&', PHP_QUERY_RFC3986);

        Mail::raw("Reset your Blind Review Vault password using this one-time link. It expires in 30 minutes.\n\n".$url, function ($message) use ($user) {
            $message->to($user->email)->subject('Reset your Blind Review Vault password');
        });
    }

    public function reset(Request $request): JsonResponse
    {
        $input = $request->validate([
            'email' => 'required|string|email|max:254',
            'token' => 'required|string|max:128',
            'password' => ['required', 'string', 'max:72', 'confirmed', PasswordRule::defaults()],
        ]);
        if (strlen($input['password']) > 72) {
            throw ValidationException::withMessages(['password' => 'Use a password of at most 72 bytes.']);
        }

        $input['email'] = strtolower($input['email']);
        $input['password_confirmation'] = $request->input('password_confirmation');
        $status = Password::reset($input, function (User $user, string $password) {
            $user->forceFill(['password' => $password, 'remember_token' => Str::random(60)])->save();
            DB::table('sessions')->where('user_id', $user->id)->delete();
            AccountActivity::record($user, 'Password reset');
        });

        if ($status !== Password::PASSWORD_RESET) {
            throw ValidationException::withMessages(['token' => 'This reset link is invalid or expired.']);
        }

        return response()->json(['message' => 'Password updated. Sign in with the new password.']);
    }
}
