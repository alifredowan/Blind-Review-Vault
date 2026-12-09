<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('sealed_packages', function (Blueprint $table) {
            $table->char('submission_lookup', 64)->nullable()->index();
        });
    }

    public function down(): void
    {
        Schema::table('sealed_packages', function (Blueprint $table) {
            $table->dropIndex(['submission_lookup']);
            $table->dropColumn('submission_lookup');
        });
    }
};
