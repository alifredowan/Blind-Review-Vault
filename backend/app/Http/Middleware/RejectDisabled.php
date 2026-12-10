<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Symfony\Component\HttpFoundation\Response;

/** A disabled account is signed out on its next request. */
class RejectDisabled
{
    public function handle(Request $request, Closure $next): Response
    {
        if ($request->user()?->disabled_at !== null) {
            Auth::logout();
            $request->session()->invalidate();

            return response()->json(['message' => 'This account is disabled. Contact the administrator.'], 401);
        }

        return $next($request);
    }
}
