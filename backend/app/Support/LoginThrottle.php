<?php

namespace App\Support;

use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\RateLimiter;

/**
 * Failed sign-in protection.
 *
 * - 3 wrong tries lock that account on that IP. Each repeat lock doubles: 60 s, 2, 4, 8, 16, then 30 minutes.
 *   The level resets after a successful sign-in or 24 hours without a lock.
 * - Per-IP limit: 20 failures within 15 minutes, across any accounts, block the IP for 15 minutes.
 * - An administrator can unlock an account (all IPs) at once.
 */
class LoginThrottle
{
    public static function key(string $kind, ?int $userId, string $identifier, ?string $ip): string
    {
        $scope = $userId
            ? 'account:'.$userId.':'.(int) Cache::get('vault-lockgen:'.$userId, 0)
            : 'identifier:'.$identifier;

        return 'vault-'.$kind.':'.hash('sha256', $scope.'|'.$ip);
    }

    /** Seconds until the next try is allowed (0 = allowed). */
    public static function lockedFor(string $key, ?string $ip): int
    {
        $until = (int) Cache::get($key.':until', 0);

        return max(0, $until - time(), self::ipBlockedFor($ip));
    }

    /** @return array{locked:int,left:int} */
    public static function failure(string $key, ?string $ip, ?int $userId): array
    {
        RateLimiter::hit(self::ipKey($ip), 900);
        $attempts = (int) config('vault.lockout.attempts', 3);

        Cache::add($key.':n', 0, 900);
        $count = (int) Cache::increment($key.':n');
        if ($count >= $attempts) {
            Cache::forget($key.':n');
            Cache::add($key.':level', 0, 86400);
            $level = (int) Cache::increment($key.':level');
            $seconds = self::lockSeconds($level);
            Cache::put($key.':until', time() + $seconds, $seconds);
            if ($userId) {
                $until = max((int) Cache::get('vault-locked-user:'.$userId, 0), time() + $seconds);
                Cache::put('vault-locked-user:'.$userId, $until, $until - time());
            }

            return ['locked' => max($seconds, self::ipBlockedFor($ip)), 'left' => 0];
        }

        $ipBlocked = self::ipBlockedFor($ip);

        return ['locked' => $ipBlocked, 'left' => $ipBlocked ? 0 : $attempts - $count];
    }

    public static function success(string $key): void
    {
        Cache::forget($key.':n');
        Cache::forget($key.':level');
        Cache::forget($key.':until');
    }

    public static function lockSeconds(int $level): int
    {
        $first = (int) config('vault.lockout.first_seconds', 60);
        $max = (int) config('vault.lockout.max_seconds', 1800);

        return (int) min($max, $first * (2 ** max(0, min($level - 1, 20))));
    }

    /** Unix time until which the account is locked on at least one IP, or null. */
    public static function lockedUntil(int $userId): ?int
    {
        $until = (int) Cache::get('vault-locked-user:'.$userId, 0);

        return $until > time() ? $until : null;
    }

    /** Administrator unlock: starts a new key generation, so every old lock and counter stops applying. */
    public static function unlock(int $userId): void
    {
        Cache::forever('vault-lockgen:'.$userId, (int) Cache::get('vault-lockgen:'.$userId, 0) + 1);
        Cache::forget('vault-locked-user:'.$userId);
        RateLimiter::clear('vault-totp-confirm:'.$userId);
    }

    private static function ipBlockedFor(?string $ip): int
    {
        $key = self::ipKey($ip);

        return RateLimiter::tooManyAttempts($key, (int) config('vault.lockout.ip_failures', 20))
            ? max(1, RateLimiter::availableIn($key)) : 0;
    }

    private static function ipKey(?string $ip): string
    {
        return 'vault-ip-failures:'.hash('sha256', (string) $ip);
    }
}
