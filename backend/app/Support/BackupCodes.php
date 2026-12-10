<?php

namespace App\Support;

use App\Models\User;

/**
 * One-time backup codes for a lost phone. Ten codes like "k7mp-2xqd" are shown once.
 * Only an HMAC-SHA256 of each code (keyed with APP_KEY) is stored, and a used code is removed.
 */
class BackupCodes
{
    public const COUNT = 10;
    private const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';

    /** @return list<string> the new plain codes, to show the user once */
    public static function generate(User $user): array
    {
        $codes = [];
        for ($i = 0; $i < self::COUNT; $i++) {
            $raw = '';
            for ($j = 0; $j < 8; $j++) {
                $raw .= self::ALPHABET[random_int(0, strlen(self::ALPHABET) - 1)];
            }
            $codes[] = substr($raw, 0, 4).'-'.substr($raw, 4);
        }

        User::whereKey($user->id)->update([
            'backup_codes' => json_encode(array_map(self::hash(...), $codes)),
        ]);

        return $codes;
    }

    public static function looksLike(string $input): bool
    {
        return preg_match('/\A[a-z0-9]{8}\z/', self::normalize($input)) === 1;
    }

    /** Checks a code and removes it, so it works only once. */
    public static function consume(User $user, string $code): bool
    {
        $raw = $user->getRawOriginal('backup_codes');
        $hashes = is_string($raw) ? (json_decode($raw, true) ?: []) : [];
        $candidate = self::hash($code);
        $match = null;
        foreach ($hashes as $index => $hash) {
            if (is_string($hash) && hash_equals($hash, $candidate)) {
                $match = $index;
            }
        }
        if ($match === null) {
            return false;
        }

        unset($hashes[$match]);

        // Compare-and-swap: two requests cannot use the same code at once.
        return User::whereKey($user->id)->where('backup_codes', $raw)
            ->update(['backup_codes' => json_encode(array_values($hashes))]) === 1;
    }

    public static function remaining(User $user): int
    {
        $raw = $user->getRawOriginal('backup_codes');

        return is_string($raw) ? count(json_decode($raw, true) ?: []) : 0;
    }

    private static function hash(string $code): string
    {
        return hash_hmac('sha256', self::normalize($code), (string) config('app.key'));
    }

    private static function normalize(string $code): string
    {
        return preg_replace('/[^a-z0-9]/', '', strtolower($code)) ?? '';
    }
}
