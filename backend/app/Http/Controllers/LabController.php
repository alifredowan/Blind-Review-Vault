<?php

namespace App\Http\Controllers;

use App\Http\Middleware\SecurityHeaders;
use App\Support\AccountActivity;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/** Security Lab: live demonstrations that SQL injection, XSS, and CSRF attacks fail. */
class LabController extends Controller
{
    private const SQL = 'select count(*) as matched from users where username = ?';

    public function sqlInjection(Request $request): JsonResponse
    {
        $input = $request->validate(['q' => 'nullable|string|max:200']);
        $value = $input['q'] ?? '';

        // The value is sent to PostgreSQL separately from the SQL text (a bound parameter),
        // so quotes, OR 1=1, comments, and UNION are compared as plain text.
        $matched = (int) DB::selectOne(self::SQL, [$value])->matched;
        $suspicious = preg_match("/'|--|;|\\/\\*|\\bor\\b|\\bunion\\b|\\bdrop\\b/i", $value) === 1;
        if ($suspicious) {
            AccountActivity::record($request->user(), 'Security Lab: SQL injection attempt blocked', $request);
        }

        return response()->json([
            'input' => $value,
            'query' => self::SQL,
            'bindings' => [$value],
            'matched' => $matched,
            'totalAccounts' => DB::table('users')->count(),
            // Shown for comparison only. This string is never executed.
            'unsafeQuery' => "select count(*) as matched from users where username = '".$value."'",
            'suspicious' => $suspicious,
        ]);
    }

    public function xss(Request $request): JsonResponse
    {
        $input = $request->validate(['text' => 'required|string|max:500']);
        $text = $input['text'];
        if (preg_match('/<\s*script|on\w+\s*=|javascript:|<\s*(img|svg|iframe)/i', $text)) {
            AccountActivity::record($request->user(), 'Security Lab: XSS payload neutralised', $request);
        }

        return response()->json([
            'received' => $text,
            'escaped' => htmlspecialchars($text, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8'),
            'headers' => SecurityHeaders::HEADERS,
        ]);
    }

    /** Reached only when the CSRF token is valid. A forged token gets 419 before this runs. */
    public function csrf(Request $request): JsonResponse
    {
        return response()->json(['accepted' => true, 'message' => 'Request accepted: the CSRF token matched this session.']);
    }
}
