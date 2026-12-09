<?php

use App\Http\Controllers\AccountController;
use App\Http\Controllers\AdminController;
use App\Http\Controllers\AuthController;
use App\Http\Controllers\RecoveryController;
use App\Http\Controllers\PackageController;
use App\Http\Middleware\RequireAdmin;
use App\Http\Middleware\RequireTwoFactor;
use App\Http\Middleware\RequireVerifiedEmail;
use Illuminate\Support\Facades\Route;

Route::prefix('api')->middleware(\App\Http\Middleware\SecurityHeaders::class)->group(function () {
    Route::get('/session', [AuthController::class, 'session'])->middleware('throttle:60,1,vault-session');
    Route::post('/login', [AuthController::class, 'login'])->middleware('throttle:30,1,vault-login');
    Route::post('/register', [AuthController::class, 'register'])->middleware('throttle:4,1,vault-register');

    Route::post('/challenge', [AuthController::class, 'challenge'])->middleware('throttle:15,1,vault-challenge');
    Route::post('/challenge/cancel', [AuthController::class, 'cancelChallenge'])->middleware('throttle:10,1,vault-cancel');
    Route::post('/forgot-password', [RecoveryController::class, 'send'])->middleware('throttle:4,1,vault-forgot');
    Route::post('/reset-password', [RecoveryController::class, 'reset'])->middleware('throttle:8,1,vault-reset');

    // Signed, expiring link from the verification email. No session needed.
    Route::get('/verify-email/{id}/{hash}', [AccountController::class, 'verifyEmail'])
        ->middleware(['signed:relative', 'throttle:10,1,vault-verify'])->name('verification.verify');

    Route::middleware('auth')->group(function () {
        Route::post('/logout', [AuthController::class, 'logout']);
        Route::post('/email/resend', [AccountController::class, 'resendVerification'])->middleware('throttle:3,10,vault-resend');

        // Step 1 of account setup: email verified. Step 2: authenticator app enrolled.
        Route::middleware(RequireVerifiedEmail::class)->group(function () {
            Route::post('/account/2fa/setup', [AccountController::class, 'setup'])->middleware('throttle:5,1,vault-setup');
            Route::post('/account/2fa/enable', [AccountController::class, 'enable'])->middleware('throttle:8,1,vault-enable');

            // Everything else requires both steps.
            Route::middleware(RequireTwoFactor::class)->group(function () {
                Route::get('/account/activity', [AccountController::class, 'activity'])->middleware('throttle:60,1,vault-activity');
                Route::get('/account/devices', [AccountController::class, 'devices'])->middleware('throttle:60,1,vault-devices');
                Route::post('/account/devices/sign-out', [AccountController::class, 'signOutDevice'])->middleware('throttle:10,1,vault-device-signout');
                Route::post('/account/devices/sign-out-others', [AccountController::class, 'signOutOthers'])->middleware('throttle:5,1,vault-device-signout-all');
                Route::post('/account/password', [AccountController::class, 'password'])->middleware('throttle:5,1,vault-password-change');
                Route::post('/account/username', [AccountController::class, 'username'])->middleware('throttle:5,1,vault-username');
                Route::post('/account/2fa/replace', [AccountController::class, 'replace'])->middleware('throttle:5,1,vault-replace');
                Route::post('/packages', [PackageController::class, 'store'])->middleware('throttle:12,1,vault-store');
                Route::get('/packages', [PackageController::class, 'show'])->middleware('throttle:30,1,vault-retrieve');
                Route::get('/packages/by-submission', [PackageController::class, 'showBySubmissionId'])->middleware('throttle:30,1,vault-submission');

                Route::get('/admin/users', [AdminController::class, 'users'])
                    ->middleware([RequireAdmin::class, 'throttle:60,1,vault-admin']);
            });
        });
    });
});
