<?php

namespace App\Http\Controllers;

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
            ->selectSub($lastSignIn, 'last_sign_in');

        if ($filter !== '') {
            // Bound parameters only: the search text never becomes part of the SQL.
            $query->where(function ($where) use ($filter) {
                foreach (['name', 'username', 'email'] as $column) {
                    $where->orWhereRaw('position(lower(?) in lower(coalesce('.$column.', \'\'))) > 0', [$filter]);
                }
            });
        }

        return response()->json([
            'users' => $query->orderByDesc('id')->limit(50)->get(),
            'total' => DB::table('users')->count(),
        ])->header('Cache-Control', 'no-store');
    }
}
