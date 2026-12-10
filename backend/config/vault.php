<?php

return [
    // Dev mailbox: stores a copy of every email (and SMS fallback) so the demo can be checked
    // without real SMTP. It only works when APP_ENV=local and the request comes from this computer.
    'dev_mailbox' => (bool) env('DEV_MAILBOX', env('APP_ENV') === 'local'),

    // Optional SMS alerts through Twilio. Leave empty to skip SMS (the text goes to the dev mailbox instead).
    'twilio' => [
        'sid' => env('TWILIO_SID'),
        'token' => env('TWILIO_TOKEN'),
        'from' => env('TWILIO_FROM'),
    ],

    // Failed sign-in lockout: 3 wrong tries lock for 60 s, then 2, 4, 8, 16 minutes, capped at 30 minutes.
    'lockout' => [
        'attempts' => 3,
        'first_seconds' => 60,
        'max_seconds' => 1800,
        // Per-IP limit across all accounts: this many failures within 15 minutes blocks the IP for 15 minutes.
        'ip_failures' => 20,
    ],
];
