<?php

namespace App\Support;

use App\Models\User;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Throwable;

/** SMS alerts through Twilio when TWILIO_SID, TWILIO_TOKEN and TWILIO_FROM are set. */
class Sms
{
    public static function configured(): bool
    {
        return filled(config('vault.twilio.sid')) && filled(config('vault.twilio.token')) && filled(config('vault.twilio.from'));
    }

    public static function send(User $user, string $text): void
    {
        if (!$user->phone) {
            return;
        }

        if (!self::configured()) {
            // No SMS provider: keep a copy for the demo instead of sending.
            DevMailbox::store('sms', $user->phone, 'SMS alert', $text);
            Log::info('SMS not sent (Twilio not configured)', ['to' => $user->phone, 'text' => $text]);

            return;
        }

        try {
            $sid = config('vault.twilio.sid');
            Http::asForm()->timeout(10)
                ->withBasicAuth($sid, config('vault.twilio.token'))
                ->post('https://api.twilio.com/2010-04-01/Accounts/'.rawurlencode($sid).'/Messages.json', [
                    'To' => $user->phone,
                    'From' => config('vault.twilio.from'),
                    'Body' => $text,
                ])->throw();
            DevMailbox::store('sms', $user->phone, 'SMS alert (sent by Twilio)', $text);
        } catch (Throwable $exception) {
            report($exception);
        }
    }
}
