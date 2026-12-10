<?php

namespace App\Support;

use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Symfony\Component\Mime\Email;
use Throwable;

/**
 * Development mailbox. When DEV_MAILBOX=true and APP_ENV=local, every email (and every SMS when Twilio
 * is not configured) is copied to the dev_mailbox table, so the demo works without real SMTP.
 * The page is readable only from this computer (127.0.0.1 / ::1).
 */
class DevMailbox
{
    public static function capturing(): bool
    {
        return (bool) config('vault.dev_mailbox') && app()->environment('local');
    }

    public static function readable(Request $request): bool
    {
        return self::capturing() && in_array($request->ip(), ['127.0.0.1', '::1'], true);
    }

    public static function store(string $channel, string $recipient, string $subject, string $body): void
    {
        if (!self::capturing()) {
            return;
        }

        try {
            DB::table('dev_mailbox')->insert([
                'channel' => $channel,
                'recipient' => mb_substr($recipient, 0, 254),
                'subject' => mb_substr($subject, 0, 200),
                'body' => $body,
                'created_at' => now(),
            ]);
        } catch (Throwable $exception) {
            report($exception);
        }
    }

    public static function fromEmail(mixed $message): void
    {
        if (!$message instanceof Email) {
            return;
        }

        $to = implode(', ', array_map(fn ($address) => $address->getAddress(), $message->getTo()));
        self::store('email', $to, (string) $message->getSubject(), (string) $message->getTextBody());
    }
}
