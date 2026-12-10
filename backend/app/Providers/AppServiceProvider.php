<?php

namespace App\Providers;

use App\Support\DevMailbox;
use Illuminate\Mail\Events\MessageSent;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\ServiceProvider;
use Illuminate\Validation\Rules\Password;

class AppServiceProvider extends ServiceProvider
{
    /**
     * Register any application services.
     */
    public function register(): void
    {
        //
    }

    /**
     * Bootstrap any application services.
     */
    public function boot(): void
    {
        // One password policy for registration, reset, and password change.
        Password::defaults(fn () => Password::min(12)
            ->letters()
            ->mixedCase()
            ->numbers()
            ->symbols()
            ->uncompromised());

        // Dev mailbox: keep a copy of every email when DEV_MAILBOX=true in a local environment.
        Event::listen(MessageSent::class, fn (MessageSent $event) => DevMailbox::fromEmail($event->message));
    }
}
