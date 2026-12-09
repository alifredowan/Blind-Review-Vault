<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration {
    public function up(): void
    {
        Schema::table('account_activity', function (Blueprint $table) {
            $table->string('device', 64)->nullable();
            $table->string('ip', 45)->nullable();
        });

        Schema::table('account_devices', function (Blueprint $table) {
            $table->string('label', 64)->nullable();
            $table->string('ip', 45)->nullable();
            $table->timestampTz('first_seen_at')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('account_activity', function (Blueprint $table) {
            $table->dropColumn(['device', 'ip']);
        });

        Schema::table('account_devices', function (Blueprint $table) {
            $table->dropColumn(['label', 'ip', 'first_seen_at']);
        });
    }
};
