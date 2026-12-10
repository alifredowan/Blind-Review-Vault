<?php

namespace App\Http\Controllers;

use App\Models\User;
use App\Support\AccountActivity;
use App\Support\LoginThrottle;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

class AdminController extends Controller
{
    public function users(Request $request): JsonResponse
    {
        $input = $request->validate(['q' => 'nullable|string|max:64']);
        $filter = trim($input['q'] ?? '');

        $lastSignIn = DB::table('account_activity')
            ->selectRaw('max(created_at)')
            ->whereColumn('account_activity.user_id', 'users.id')
            ->whereIn('event', ['Sign-in', 'New device sign-in']);

        $query = DB::table('users')
            ->select(['id', 'name', 'username', 'email', 'is_admin', 'created_at'])
            ->selectRaw('email_verified_at is not null as verified')
            ->selectRaw('totp_secret is not null as two_factor')
            ->selectRaw('disabled_at is not null as disabled')
            ->selectSub($lastSignIn, 'last_sign_in');

        if ($filter !== '') {
            // Bound parameters only: the search text never becomes part of the SQL.
            $query->where(function ($where) use ($filter) {
                foreach (['name', 'username', 'email'] as $column) {
                    $where->orWhereRaw('position(lower(?) in lower(coalesce('.$column.', \'\'))) > 0', [$filter]);
                }
            });
        }

        $users = $query->orderByDesc('id')->limit(50)->get()->map(function ($row) {
            $until = LoginThrottle::lockedUntil($row->id);
            $row->locked_until = $until ? date(DATE_ATOM, $until) : null;

            return $row;
        });

        return response()->json([
            'users' => $users,
            'total' => DB::table('users')->count(),
            'me' => $request->user()->id,
        ])->header('Cache-Control', 'no-store');
    }

    /** Security log: every account's events, searchable by event, account, device, or IP. */
    public function activity(Request $request): JsonResponse
    {
        $input = $request->validate(['q' => 'nullable|string|max:64', 'failed' => 'nullable|boolean']);
        $filter = trim($input['q'] ?? '');

        $query = DB::table('account_activity')->join('users', 'users.id', '=', 'account_activity.user_id')
            ->select(['account_activity.id', 'account_activity.event', 'account_activity.device', 'account_activity.ip',
                'account_activity.created_at', 'users.username', 'users.email']);
        if ($filter !== '') {
            $query->where(function ($where) use ($filter) {
                foreach (['account_activity.event', 'account_activity.device', 'account_activity.ip', 'users.username', 'users.email'] as $column) {
                    $where->orWhereRaw('position(lower(?) in lower(coalesce('.$column.', \'\'))) > 0', [$filter]);
                }
            });
        }
        if ($request->boolean('failed')) {
            $query->where(function ($where) {
                foreach (['Failed%', 'Account locked%', 'Blocked%', 'Security Lab%', 'Account secured%'] as $pattern) {
                    $where->orWhere('account_activity.event', 'like', $pattern);
                }
            });
        }

        return response()->json([
            'activity' => $query->orderByDesc('account_activity.id')->limit(100)->get(),
        ])->header('Cache-Control', 'no-store');
    }

    public function unlock(Request $request, User $user): JsonResponse
    {
        LoginThrottle::unlock($user->id);
        AccountActivity::record($user, 'Account unlocked by administrator', $request);

        return response()->json(['message' => ($user->username ?? $user->email).' can sign in again.']);
    }

    public function setDisabled(Request $request, User $user): JsonResponse
    {
        $input = $request->validate(['disabled' => 'required|boolean']);
        abort_if($user->id === $request->user()->id, 422, 'You cannot disable your own account.');

        $user->forceFill(['disabled_at' => $input['disabled'] ? now() : null])->save();
        if ($input['disabled']) {
            // Signed out everywhere at once.
            DB::table('sessions')->where('user_id', $user->id)->delete();
        }
        AccountActivity::record($user, $input['disabled'] ? 'Account disabled by administrator' : 'Account enabled by administrator', $request);

        return response()->json([
            'message' => ($user->username ?? $user->email).($input['disabled'] ? ' is disabled and signed out.' : ' is enabled again.'),
        ]);
    }
}
