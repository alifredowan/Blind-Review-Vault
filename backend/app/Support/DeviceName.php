<?php

namespace App\Support;

class DeviceName
{
    /** Turns a User-Agent header into a short label such as "Chrome on Windows". */
    public static function from(?string $agent): string
    {
        $agent = (string) $agent;
        $find = function (array $options) use ($agent): string {
            foreach ($options as $needle => $name) {
                if (str_contains($agent, $needle)) {
                    return $name;
                }
            }

            return 'Unknown';
        };

        $browser = $find(['Edg/' => 'Edge', 'OPR/' => 'Opera', 'SamsungBrowser/' => 'Samsung Internet',
            'Firefox/' => 'Firefox', 'Chrome/' => 'Chrome', 'Safari/' => 'Safari']);
        $system = $find(['Windows' => 'Windows', 'Android' => 'Android', 'iPhone' => 'iPhone', 'iPad' => 'iPad',
            'Mac OS' => 'macOS', 'CrOS' => 'ChromeOS', 'Linux' => 'Linux']);

        return $browser === 'Unknown' && $system === 'Unknown' ? 'Unknown device' : $browser.' on '.$system;
    }
}
