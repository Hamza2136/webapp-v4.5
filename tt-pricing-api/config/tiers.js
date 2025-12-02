// config/tiers.js
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// assume tiers.json is at project root (one level up from config/)
const TIERS_PATH = process.env.TIERS_PATH || path.join(__dirname, "..", "tiers.json");

let cachedConfig = null;

function validateConfig(config) {
  if (!config) throw new Error("Config is null or undefined");
  if (!config.tiersVersion || typeof config.tiersVersion !== "string") {
    throw new Error("Missing or invalid tiersVersion");
  }
  if (!Array.isArray(config.bands)) throw new Error("bands must be an array");
  if (config.bands.length === 0) throw new Error("bands array is empty");
  config.bands.forEach((band, index) => {
    if (!Array.isArray(band) || band.length !== 3) {
      throw new Error(`Band ${index} must be an array of 3 elements [start, end, rate]`);
    }
    const [start, end, rate] = band;
    if (typeof start !== "number" || start < 1) throw new Error(`Band ${index}: start must be a positive number`);
    if (typeof end !== "number" || end < start) throw new Error(`Band ${index}: end must be >= start`);
    if (typeof rate !== "number" || rate <= 0) throw new Error(`Band ${index}: rate must be a positive number`);
  });
  return true;
}

function loadConfig() {
  const fileContent = fs.readFileSync(TIERS_PATH, "utf8");
  const cfg = JSON.parse(fileContent);
  validateConfig(cfg);
  return cfg;
}

function ensureLoaded() {
  if (!cachedConfig) {
    try {
      cachedConfig = loadConfig();
      console.log(`[Tiers Config] Loaded version ${cachedConfig.tiersVersion} from ${TIERS_PATH}`);
    } catch (err) {
      console.error("[Tiers Config] Failed to load:", err.message);
      throw err;
    }
  }
}

export function getBands() {
  ensureLoaded();
  return cachedConfig.bands;
}

export function getTiersVersion() {
  ensureLoaded();
  return cachedConfig.tiersVersion;
}

// For manual reload (not used in Vercel, but available)
export function reloadConfig() {
  cachedConfig = loadConfig();
  return cachedConfig;
}
