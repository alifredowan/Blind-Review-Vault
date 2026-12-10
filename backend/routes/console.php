<?php

use App\Models\User;
use Illuminate\Foundation\Inspiring;
use Illuminate\Support\Facades\Artisan;

Artisan::command('inspire', function () {
    $this->comment(Inspiring::quote());
})->purpose('Display an inspiring quote');

Artisan::command('vault:make-admin {email} {--revoke}', function (string $email) {
    $user = User::where('email', strtolower(trim($email)))->first();
    if (!$user) {
        $this->error('No account uses that email address.');

        return 1;
    }

    $user->forceFill(['is_admin' => !$this->option('revoke')])->save();
    $this->info($user->email.($this->option('revoke') ? ' is no longer an administrator.' : ' is now an administrator.'));

    return 0;
})->purpose('Grant or revoke administrator access for an account');

Artisan::command('vault:reset-2fa {email}', function (string $email) {
    $user = User::where('email', strtolower(trim($email)))->first();
    if (!$user) {
        $this->error('No account uses that email address.');

        return 1;
    }

    $user->forceFill(['totp_secret' => null, 'totp_last_step' => null, 'backup_codes' => null])->save();
    \Illuminate\Support\Facades\DB::table('sessions')->where('user_id', $user->id)->delete();
    $this->info('Authenticator removed for '.$user->email.'. They must set up a new one at next sign-in.');

    return 0;
})->purpose('Remove a lost authenticator so the user can enroll a new one');

Artisan::command('vault:unlock {email}', function (string $email) {
    $user = User::where('email', strtolower(trim($email)))->first();
    if (!$user) {
        $this->error('No account uses that email address.');

        return 1;
    }

    \App\Support\LoginThrottle::unlock($user->id);
    $this->info($user->email.' is unlocked and can sign in again.');

    return 0;
})->purpose('Clear failed sign-in lockouts for an account');
