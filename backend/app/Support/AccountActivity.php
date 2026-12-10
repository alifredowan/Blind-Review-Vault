<?php

namespace App\Support;

use App\Models\User;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cookie;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\URL;
use Throwable;

class AccountActivity
{
    public static function record(User|int $user, string $event, ?Request $request = null): void
    {
        $request ??= request();
        DB::table('account_activity')->insert([
            'user_id' => $user instanceof User ? $user->id : $user,
            'event' => $event,
            'device' => DeviceName::from($request?->userAgent()),
            'ip' => $request?->ip(),
            'created_at' => now(),
        ]);
    }

    public static function login(Request $request, User $user): void
    {
        $token = $request->cookie('vault_device');
        if (!is_string($token) || !preg_match('/\A[a-f0-9]{64}\z/', $token)) {
            $token = bin2hex(random_bytes(32));
        }

        $label = DeviceName::from($request->userAgent());
        $device = [
            'user_id' => $user->id,
            'token_hash' => hash('sha256', $token),
        ];
        $seen = ['last_seen_at' => now(), 'label' => $label, 'ip' => $request->ip()];
        $new = DB::table('account_devices')->insertOrIgnore($device + $seen + ['first_seen_at' => now()]) === 1;
        if (!$new) {
            DB::table('account_devices')->where($device)->update($seen);
        }

        Cookie::queue('vault_device', $token, 60 * 24 * 90);
        self::record($user, $new ? 'New device sign-in' : 'Sign-in', $request);

        if ($new) {
            $deviceId = DB::table('account_devices')->where($device)->value('id');
            $time = now()->utc()->format('Y-m-d H:i:s').' UTC';
            $ip = $request->ip();
            $notMe = self::notMeLink($user, (int) $deviceId);
            try {
                Mail::raw("Hello {$user->name},\n\nYour Blind Review Vault account just signed in on a new device.\n\nDevice: {$label}\nIP address: {$ip}\nTime: {$time}\n\nIf this was you, you can ignore this email.\n\nIf this was NOT you, open this link. It signs out every device at once, blocks the current password, and sends you a password reset link:\n{$notMe}\n\nThe link works once and expires in 7 days.", function ($message) use ($user) {
                    $message->to($user->email)->subject('Blind Review Vault new device sign-in');
                });
            } catch (Throwable $exception) {
                report($exception);
            }
            Sms::send($user, "Blind Review Vault: new sign-in on {$label} ({$ip}) at {$time}. Not you? Check your email for the \"This wasn't me\" link.");
        }
    }

    /** Short fingerprint of the current password hash. The "not me" link stops working once the password changes. */
    public static function passwordVersion(User $user): string
    {
        return substr(hash('sha256', (string) $user->getAuthPassword()), 0, 16);
    }

    private static function notMeLink(User $user, int $deviceId): string
    {
        $path = URL::temporarySignedRoute('security.not-me', now()->addDays(7), [
            'user' => $user->id,
            'device' => $deviceId,
            'v' => self::passwordVersion($user),
        ], false);

        return rtrim(config('app.frontend_url'), '/').'/?'.http_build_query(['secure' => $path], '', '&', PHP_QUERY_RFC3986);
    }
}
