<?php

namespace App\Http\Controllers;

use App\Support\DevMailbox;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

class DevMailboxController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        abort_unless(DevMailbox::readable($request), 404);
        $input = $request->validate(['q' => 'nullable|string|max:64']);
        $filter = trim($input['q'] ?? '');

        $query = DB::table('dev_mailbox');
        if ($filter !== '') {
            $query->where(function ($where) use ($filter) {
                foreach (['recipient', 'subject', 'body'] as $column) {
                    $where->orWhereRaw('position(lower(?) in lower('.$column.')) > 0', [$filter]);
                }
            });
        }

        return response()->json([
            'messages' => $query->orderByDesc('id')->limit(50)->get(['id', 'channel', 'recipient', 'subject', 'body', 'created_at']),
        ]);
    }

    public function clear(Request $request): JsonResponse
    {
        abort_unless(DevMailbox::readable($request), 404);
        DB::table('dev_mailbox')->delete();

        return response()->json(['messages' => []]);
    }
}
