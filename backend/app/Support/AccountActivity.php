<?php

namespace App\Support;

use App\Models\User;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cookie;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Mail;
use Throwable;

class AccountActivity
{
    public static function record(User $user, string $event): void
    {
        DB::table('account_activity')->insert([
            'user_id' => $user->id,
            'event' => $event,
            'created_at' => now(),
        ]);
    }

    public static function login(Request $request, User $user): void
    {
        $token = $request->cookie('vault_device');
        if (!is_string($token) || !preg_match('/\A[a-f0-9]{64}\z/', $token)) {
            $token = bin2hex(random_bytes(32));
        }

        $device = [
            'user_id' => $user->id,
            'token_hash' => hash('sha256', $token),
        ];
        $new = DB::table('account_devices')->insertOrIgnore($device + ['last_seen_at' => now()]) === 1;
        if (!$new) {
            DB::table('account_devices')->where($device)->update(['last_seen_at' => now()]);
        }

        Cookie::queue('vault_device', $token, 60 * 24 * 90);
        self::record($user, $new ? 'New device sign-in' : 'Sign-in');

        if ($new) {
            try {
                $time = now()->utc()->format('Y-m-d H:i:s').' UTC';
                Mail::raw("Your Blind Review Vault account signed in from a new browser on {$time}. If this was unexpected, reset your password.", function ($message) use ($user) {
                    $message->to($user->email)->subject('Blind Review Vault new device sign-in');
                });
            } catch (Throwable $exception) {
                report($exception);
            }
        }
    }
}
