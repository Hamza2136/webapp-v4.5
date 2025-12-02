<?php
// PHP Tiers Configuration Loader
// Simple in-process cache - reloads on each PHP process start

// Get tiers file path from environment or use default
function getTiersFilePath() {
    $envPath = getenv('TIERS_PATH');
    return $envPath !== false ? $envPath : __DIR__ . '/tiers.json';
}

// In-process cache (static variable)
$GLOBALS['_tiers_cache'] = null;

/**
 * Validate tiers configuration structure
 */
function validateTiersConfig($config) {
    if (!$config) {
        throw new Exception('Config is null or empty');
    }
    
    if (!isset($config['tiersVersion']) || !is_string($config['tiersVersion'])) {
        throw new Exception('Missing or invalid tiersVersion');
    }
    
    if (!isset($config['bands']) || !is_array($config['bands'])) {
        throw new Exception('bands must be an array');
    }
    
    if (count($config['bands']) === 0) {
        throw new Exception('bands array is empty');
    }
    
    // Validate each band
    foreach ($config['bands'] as $index => $band) {
        if (!is_array($band) || count($band) !== 3) {
            throw new Exception("Band $index must be an array of 3 elements [start, end, rate]");
        }
        
        list($start, $end, $rate) = $band;
        
        if (!is_numeric($start) || $start < 1) {
            throw new Exception("Band $index: start must be a positive number");
        }
        
        if (!is_numeric($end) || $end < $start) {
            throw new Exception("Band $index: end must be >= start");
        }
        
        if (!is_numeric($rate) || $rate <= 0) {
            throw new Exception("Band $index: rate must be a positive number");
        }
    }
    
    return true;
}

/**
 * Load and parse tiers configuration from file
 */
function loadTiersConfig() {
    $tiersPath = getTiersFilePath();
    
    try {
        if (!file_exists($tiersPath)) {
            throw new Exception("Tiers file not found: $tiersPath");
        }
        
        $fileContent = file_get_contents($tiersPath);
        if ($fileContent === false) {
            throw new Exception("Failed to read tiers file: $tiersPath");
        }
        
        $config = json_decode($fileContent, true);
        if ($config === null) {
            throw new Exception("Invalid JSON in tiers file: " . json_last_error_msg());
        }
        
        // Validate structure
        validateTiersConfig($config);
        
        error_log("[Tiers Config] Loaded version {$config['tiersVersion']} from $tiersPath");
        return $config;
    } catch (Exception $e) {
        error_log("[Tiers Config] Error loading $tiersPath: " . $e->getMessage());
        
        // If cache exists, return it and warn
        if ($GLOBALS['_tiers_cache'] !== null) {
            error_log('[Tiers Config] Using cached version due to load error');
            return $GLOBALS['_tiers_cache'];
        }
        
        throw new Exception("Failed to load tiers configuration: " . $e->getMessage());
    }
}

/**
 * Get pricing bands
 * @return array Array of [start, end, rate] tuples
 */
function bands() {
    if ($GLOBALS['_tiers_cache'] === null) {
        $GLOBALS['_tiers_cache'] = loadTiersConfig();
    }
    
    return $GLOBALS['_tiers_cache']['bands'];
}

/**
 * Get tiers version
 * @return string Version string
 */
function tiers_version() {
    if ($GLOBALS['_tiers_cache'] === null) {
        $GLOBALS['_tiers_cache'] = loadTiersConfig();
    }
    
    return $GLOBALS['_tiers_cache']['tiersVersion'];
}

/**
 * Force reload configuration (for testing)
 */
function reload_tiers_config() {
    $GLOBALS['_tiers_cache'] = loadTiersConfig();
    return $GLOBALS['_tiers_cache'];
}

// Initialize on file include
try {
    $GLOBALS['_tiers_cache'] = loadTiersConfig();
} catch (Exception $e) {
    error_log('[Tiers Config] Failed to initialize: ' . $e->getMessage());
    // Don't exit in PHP - let the request handler deal with it
}
?>
