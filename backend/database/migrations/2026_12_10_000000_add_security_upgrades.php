<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration {
    public function up(): void
    {
        Schema::table('users', function (Blueprint $table) {
            // JSON list of HMAC-SHA256 hashes of unused one-time backup codes.
            $table->text('backup_codes')->nullable();
            $table->string('phone', 16)->nullable();
            $table->timestampTz('disabled_at')->nullable();
        });

        Schema::create('dev_mailbox', function (Blueprint $table) {
            $table->id();
            $table->string('channel', 8)->default('email');
            $table->string('recipient', 254);
            $table->string('subject', 200);
            $table->text('body');
            $table->timestampTz('created_at');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('dev_mailbox');
        Schema::table('users', function (Blueprint $table) {
            $table->dropColumn(['backup_codes', 'phone', 'disabled_at']);
        });
    }
};
