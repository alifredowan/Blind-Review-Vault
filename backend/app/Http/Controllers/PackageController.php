<?php

namespace App\Http\Controllers;

use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Validator;

class PackageController extends Controller
{
    private const MAX_CIPHERTEXT = 6291456;

    public function store(Request $request): JsonResponse
    {
        if (!$request->isJson()) {
            return $this->response(['message' => 'Send an application/json package.'], 415);
        }
        $body = $request->getContent();
        if (strlen($body) > self::MAX_CIPHERTEXT + 2048) {
            return $this->response(['message' => 'Package exceeds the size limit.'], 413);
        }

        try {
            $envelope = json_decode($body, true, 8, JSON_THROW_ON_ERROR);
        } catch (\JsonException) {
            return $this->response(['message' => 'Invalid package JSON.'], 400);
        }

        $validator = Validator::make(['package' => $envelope], [
            'package' => 'required|array:version,iv,wrapped,ciphertext',
            'package.version' => 'required|integer|in:1',
            'package.iv' => 'required|string|size:16',
            'package.wrapped' => 'required|string|size:344',
            'package.ciphertext' => 'required|string|min:24|max:'.self::MAX_CIPHERTEXT,
        ]);
        if ($validator->fails() || $envelope['version'] !== 1 ||
            !$this->validBase64($envelope['iv'], 12, 12) ||
            !$this->validBase64($envelope['wrapped'], 256, 256) ||
            !$this->validBase64($envelope['ciphertext'], 16)) {
            return $this->response(['message' => 'Invalid version 1 envelope.'], 422);
        }

        $submissionId = $request->header('X-Submission-ID');
        if ($submissionId !== null && !$this->validSubmissionId($submissionId)) {
            return $this->response(['message' => 'Use 1–32 letters, digits, or hyphens for the submission ID.'], 422);
        }

        $receipt = rtrim(strtr(base64_encode(random_bytes(32)), '+/', '-_'), '=');
        DB::table('sealed_packages')->insert([
            'receipt_hash' => hash('sha256', $receipt),
            'envelope' => json_encode($envelope, JSON_THROW_ON_ERROR),
            'submission_lookup' => $submissionId === null ? null : $this->submissionLookup($request, $submissionId),
            'created_at' => DB::raw('clock_timestamp()'),
        ]);

        return $this->response(['receipt' => $receipt], 201);
    }

    public function show(Request $request): JsonResponse
    {
        $receipt = $request->bearerToken();
        if (!is_string($receipt) || !preg_match('/\A[A-Za-z0-9_-]{43}\z/', $receipt)) {
            return $this->response(['message' => 'A valid retrieval receipt is required.'], 400);
        }

        $envelope = DB::table('sealed_packages')
            ->where('receipt_hash', hash('sha256', $receipt))->value('envelope');

        return $envelope === null
            ? $this->response(['message' => 'Package not found.'], 404)
            : $this->response(json_decode($envelope, true, 8, JSON_THROW_ON_ERROR));
    }

    public function showBySubmissionId(Request $request): JsonResponse
    {
        $submissionId = $request->header('X-Submission-ID');
        if ($submissionId === null || !$this->validSubmissionId($submissionId)) {
            return $this->response(['message' => 'Use 1–32 letters, digits, or hyphens for the submission ID.'], 422);
        }

        $envelope = DB::table('sealed_packages')
            ->where('submission_lookup', $this->submissionLookup($request, $submissionId))
            ->orderByDesc('created_at')
            ->orderByDesc('receipt_hash')
            ->value('envelope');

        return $envelope === null
            ? $this->response(['message' => 'No stored submission matches that ID for your account.'], 404)
            : $this->response(json_decode($envelope, true, 8, JSON_THROW_ON_ERROR));
    }

    private function validSubmissionId(string $submissionId): bool
    {
        return preg_match('/\A[A-Za-z0-9-]{1,32}\z/', $submissionId) === 1;
    }

    private function submissionLookup(Request $request, string $submissionId): string
    {
        $accountId = $request->user()->getAuthIdentifier();

        return hash_hmac('sha256', "submission-lookup:{$accountId}:{$submissionId}", config('app.key'));
    }

    private function response(array $data, int $status = 200): JsonResponse
    {
        return response()->json($data, $status, [
            'Cache-Control' => 'no-store',
            'X-Content-Type-Options' => 'nosniff',
            'X-Frame-Options' => 'DENY',
            'Referrer-Policy' => 'no-referrer',
        ]);
    }

    private function validBase64(string $value, int $min, ?int $max = null): bool
    {
        $decoded = base64_decode($value, true);

        return $decoded !== false && base64_encode($decoded) === $value &&
            strlen($decoded) >= $min && ($max === null || strlen($decoded) <= $max);
    }
}
