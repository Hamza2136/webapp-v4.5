// api/app.js
import express from "express";
import helmet from "helmet";
import cors from "cors";
import { getBands, getTiersVersion } from "../config/tiers.js";

const app = express();
app.use(helmet());
app.use(cors({ origin: true }));
app.use(express.json());

// ----------------- Simple in-memory rate limiter -----------------
// NOTE: serverless environments may reuse containers between requests.
// This in-memory limiter is best-effort (prevents quick abuse) but NOT
// a global distributed limiter. For production-grade limits use Redis.
const WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const MAX_REQUESTS = 100;
const ipRequestCounts = new Map();

// cleanup to avoid memory growth in long-lived container
function cleanupOldEntries() {
  const now = Date.now();
  for (const [ip, data] of ipRequestCounts.entries()) {
    if (now - data.startTime > WINDOW_MS) ipRequestCounts.delete(ip);
  }
}
// run cleanup periodically if container is reused
setInterval(cleanupOldEntries, 60 * 1000);

const rateLimiter = (req, res, next) => {
  try {
    const ip = req.headers["x-forwarded-for"]?.split(",")[0]?.trim() || req.ip || req.socket.remoteAddress || "unknown";
    const now = Date.now();

    const data = ipRequestCounts.get(ip);
    if (!data) {
      ipRequestCounts.set(ip, { count: 1, startTime: now });
      return next();
    }

    // reset if window passed
    if (now - data.startTime > WINDOW_MS) {
      ipRequestCounts.set(ip, { count: 1, startTime: now });
      return next();
    }

    data.count++;
    if (data.count > MAX_REQUESTS) {
      const retryAfter = Math.ceil((data.startTime + WINDOW_MS - now) / 1000);
      return res.status(429).json({
        error: "Too many requests, please try again later.",
        retryAfter
      });
    }

    ipRequestCounts.set(ip, data);
    return next();
  } catch (err) {
    // On any error, allow request (fail-open) but log
    console.warn("Rate limiter error:", err);
    return next();
  }
};

// apply only to API routes
app.use("/api/", rateLimiter);

// ----------------- Helpers (pricing) -----------------
function maintenanceRate() {
  const v = Number(process.env.MAINTENANCE_RATE);
  return Number.isFinite(v) && v >= 0 ? v : 0.10;
}

function getTermDiscountRate(years) {
  if (years === 2) return 0;
  if (years === 3) {
    const v = Number(process.env.TERM_DISCOUNT_Y3);
    return Number.isFinite(v) && v >= 0 ? v : 0.05;
  }
  if (years === 4) {
    const v = Number(process.env.TERM_DISCOUNT_Y4);
    return Number.isFinite(v) && v >= 0 ? v : 0.10;
  }
  return 0;
}

function getUpfrontDiscountRate() {
  if (process.env.UPFRONT_DISCOUNT_APPLIES === "true") {
    const v = Number(process.env.UPFRONT_DISCOUNT_RATE);
    return Number.isFinite(v) && v >= 0 ? v : 0;
  }
  return 0;
}

function progressive(msu) {
  let sum = 0;
  const tiers = getBands();
  for (const [start, end, rate] of tiers) {
    const qty = Math.max(0, Math.min(msu, end) - start + 1);
    if (qty > 0) sum += qty * rate;
  }
  return sum;
}

// ----------------- Routes -----------------
app.get("/api/price", (_req, res) => {
  res.json({
    message: "TT Pricing API",
    version: "v1.1",
    method: "POST",
    endpoint: "/api/price",
    body: { msu: 890 }
  });
});

app.post("/api/price", (req, res) => {
  try {
    const { msu = 0, term = 2, ttsql = false, vsam = false } = req.body || {};
    const m = Number(msu) || 0;
    const contractTerm = Number(term) || 2;

    if (m < 1 || m > 2_000_000) {
      return res.status(400).json({ error: "invalid msu" });
    }

    if (![2, 3, 4].includes(contractTerm)) {
      return res.status(400).json({ error: "invalid term, must be 2, 3, or 4" });
    }

    let baseRaw = progressive(m);

    if (ttsql) baseRaw *= 1.20;
    if (vsam) baseRaw *= 1.15;

    const base = Math.round(baseRaw);
    const mRate = maintenanceRate();
    const maintenance = Math.round(base * mRate);
    const yearly = base + maintenance;

    const upliftCOI = 0;
    const partnerDiscount = 0;
    const upfrontDiscountRate = getUpfrontDiscountRate();

    const terms = [2, 3, 4].map((years) => {
      const termDiscountRate = getTermDiscountRate(years);
      const termDiscountAmount = Math.round(yearly * years * termDiscountRate);
      const upfrontDiscountAmount = Math.round(yearly * years * upfrontDiscountRate);

      const subtotal = (yearly * years) - termDiscountAmount - upfrontDiscountAmount + upliftCOI;
      const total = subtotal - partnerDiscount;
      const effective = Number((total / (m * years)).toFixed(2));

      return {
        years,
        yearly,
        termDiscountRate,
        termDiscountAmount,
        upfrontDiscountRate,
        upfrontDiscountAmount,
        subtotal,
        total,
        effective
      };
    });

    const selectedTerm = terms[contractTerm - 2];

    res.json({
      quoteId: `Q${Date.now()}`,
      version: "Version 4.5",
      tiersVersion: getTiersVersion(),
      mode: "customer",
      msu: m,
      term: contractTerm,
      ttsql,
      vsam,
      base,
      maintenanceRate: mRate,
      maintenance,
      upliftCOI,
      partnerDiscount,
      subtotal: selectedTerm.subtotal,
      total: selectedTerm.total,
      effective: selectedTerm.effective,
      terms
    });
  } catch (err) {
    console.error("POST /api/price error:", err);
    res.status(500).json({ error: "internal server error" });
  }
});

// ----------------- Export only the app -----------------
export default app;
