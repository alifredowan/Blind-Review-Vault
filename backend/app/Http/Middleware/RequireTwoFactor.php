<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

class RequireTwoFactor
{
    public function handle(Request $request, Closure $next): Response
    {
        if ($request->user()?->totp_secret === null) {
            return response()->json([
                'message' => 'Set up an authenticator app before continuing.',
                'code' => 'two_factor_required',
            ], 403);
        }

        return $next($request);
    }
}
