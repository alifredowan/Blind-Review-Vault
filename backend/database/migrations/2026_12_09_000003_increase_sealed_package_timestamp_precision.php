<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('sealed_packages', function (Blueprint $table) {
            $table->timestampTz('created_at', 6)->change();
        });
    }

    public function down(): void
    {
        Schema::table('sealed_packages', function (Blueprint $table) {
            $table->timestampTz('created_at', 0)->change();
        });
    }
};
