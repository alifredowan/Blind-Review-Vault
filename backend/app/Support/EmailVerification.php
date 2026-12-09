<?php

namespace App\Support;

use App\Models\User;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\URL;
use Throwable;

class EmailVerification
{
    public static function send(User $user): void
    {
        // Relative signed path, opened through the frontend origin (Vite proxies /api to Laravel).
        $path = URL::temporarySignedRoute('verification.verify', now()->addMinutes(60), [
            'id' => $user->id,
            'hash' => sha1($user->email),
        ], false);
        $url = rtrim(config('app.frontend_url'), '/').$path;

        try {
            Mail::raw("Confirm your Blind Review Vault email address using this link. It expires in 60 minutes.\n\n".$url, function ($message) use ($user) {
                $message->to($user->email)->subject('Confirm your Blind Review Vault email address');
            });
        } catch (Throwable $exception) {
            report($exception);
        }
    }
}
