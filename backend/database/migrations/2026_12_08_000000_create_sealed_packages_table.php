<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('sealed_packages', function (Blueprint $table) {
            $table->char('receipt_hash', 64)->primary();
            $table->jsonb('envelope');
            $table->timestampTz('created_at');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('sealed_packages');
    }
};
