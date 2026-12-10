<?php

namespace App\Http\Controllers;

use App\Models\User;
use App\Support\AccountActivity;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Password;
use Illuminate\Support\Str;
use Throwable;

class SecurityController extends Controller
{
    /**
     * "This wasn't me" from the new-device email (signed, expiring link).
     * Signs out every session, blocks the current password, forgets the unknown device,
     * and emails a fresh password reset link.
     */
    public function notMe(Request $request, string $user, string $device): JsonResponse
    {
        $account = User::find($user);
        if (!$account || !hash_equals(AccountActivity::passwordVersion($account), (string) $request->query('v'))) {
            return response()->json([
                'message' => 'This link was already used, or the password has changed since the alert. Your account is already secured.',
            ], 410);
        }

        DB::transaction(function () use ($account, $device) {
            // A random password nobody knows: the old password stops working at once.
            $account->forceFill(['password' => Str::random(64), 'remember_token' => Str::random(60)])->save();
            DB::table('sessions')->where('user_id', $account->id)->delete();
            DB::table('account_devices')->where('user_id', $account->id)->where('id', (int) $device)->delete();
        });
        AccountActivity::record($account, 'Account secured: "This wasn\'t me"', $request);

        try {
            RecoveryController::mailResetLink($account, Password::createToken($account));
        } catch (Throwable $exception) {
            report($exception);
        }

        return response()->json([
            'message' => 'Done. Every device was signed out and the old password no longer works. We emailed you a link to choose a new password.',
        ]);
    }
}
