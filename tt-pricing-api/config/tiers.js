// Node.js Tiers Configuration Loader
// Supports hot reload via file watching

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Get tiers file path from environment or use default
const TIERS_PATH = process.env.TIERS_PATH || path.join(__dirname, 'tiers.json');

// In-memory cache
let cachedConfig = null;
let fileWatcher = null;

/**
 * Validate tiers configuration structure
 */
function validateConfig(config) {
  if (!config) {
    throw new Error('Config is null or undefined');
  }
  
  if (!config.tiersVersion || typeof config.tiersVersion !== 'string') {
    throw new Error('Missing or invalid tiersVersion');
  }
  
  if (!Array.isArray(config.bands)) {
    throw new Error('bands must be an array');
  }
  
  if (config.bands.length === 0) {
    throw new Error('bands array is empty');
  }
  
  // Validate each band
  config.bands.forEach((band, index) => {
    if (!Array.isArray(band) || band.length !== 3) {
      throw new Error(`Band ${index} must be an array of 3 elements [start, end, rate]`);
    }
    
    const [start, end, rate] = band;
    
    if (typeof start !== 'number' || start < 1) {
      throw new Error(`Band ${index}: start must be a positive number`);
    }
    
    if (typeof end !== 'number' || end < start) {
      throw new Error(`Band ${index}: end must be >= start`);
    }
    
    if (typeof rate !== 'number' || rate <= 0) {
      throw new Error(`Band ${index}: rate must be a positive number`);
    }
  });
  
  return true;
}

/**
 * Load and parse tiers configuration from file
 */
function loadConfig() {
  try {
    const fileContent = fs.readFileSync(TIERS_PATH, 'utf-8');
    const config = JSON.parse(fileContent);
    
    // Validate structure
    validateConfig(config);
    
    console.log(`[Tiers Config] Loaded version ${config.tiersVersion} from ${TIERS_PATH}`);
    return config;
  } catch (error) {
    console.error(`[Tiers Config] Error loading ${TIERS_PATH}:`, error.message);
    
    // If cache exists, return it and warn
    if (cachedConfig) {
      console.warn('[Tiers Config] Using cached version due to load error');
      return cachedConfig;
    }
    
    throw new Error(`Failed to load tiers configuration: ${error.message}`);
  }
}

/**
 * Initialize file watcher for hot reload
 */
function initFileWatcher() {
  if (fileWatcher) {
    return; // Already watching
  }
  
  try {
    fileWatcher = fs.watch(TIERS_PATH, (eventType, filename) => {
      if (eventType === 'change') {
        console.log(`[Tiers Config] File changed, reloading...`);
        try {
          cachedConfig = loadConfig();
          console.log(`[Tiers Config] Hot reload successful - version ${cachedConfig.tiersVersion}`);
        } catch (error) {
          console.error('[Tiers Config] Hot reload failed:', error.message);
        }
      }
    });
    
    console.log('[Tiers Config] File watcher initialized');
  } catch (error) {
    console.warn('[Tiers Config] Could not initialize file watcher:', error.message);
  }
}

/**
 * Get pricing bands
 * @returns {Array<Array<number>>} Array of [start, end, rate] tuples
 */
export function getBands() {
  if (!cachedConfig) {
    cachedConfig = loadConfig();
    initFileWatcher();
  }
  
  return cachedConfig.bands;
}

/**
 * Get tiers version
 * @returns {string} Version string
 */
export function getTiersVersion() {
  if (!cachedConfig) {
    cachedConfig = loadConfig();
    initFileWatcher();
  }
  
  return cachedConfig.tiersVersion;
}

/**
 * Force reload configuration (for testing)
 */
export function reloadConfig() {
  cachedConfig = loadConfig();
  return cachedConfig;
}

/**
 * Clean up file watcher (for graceful shutdown)
 */
export function cleanup() {
  if (fileWatcher) {
    fileWatcher.close();
    fileWatcher = null;
    console.log('[Tiers Config] File watcher closed');
  }
}

// Handle process termination
process.on('SIGINT', cleanup);
process.on('SIGTERM', cleanup);

// Initialize on module load
try {
  cachedConfig = loadConfig();
  initFileWatcher();
} catch (error) {
  console.error('[Tiers Config] Failed to initialize:', error.message);
  process.exit(1);
}
