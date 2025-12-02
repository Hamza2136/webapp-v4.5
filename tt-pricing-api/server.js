import express from "express";
import helmet from "helmet";
import cors from "cors";
import { getBands, getTiersVersion } from "../../config/tiers.js";

const app = express();
app.use(helmet());
app.use(cors({ origin: true }));
app.use(express.json());

// Simple in-memory rate limiter
const WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const MAX_REQUESTS = 100;
const ipRequestCounts = new Map();

// Clean up old entries every minute to prevent memory leaks
setInterval(() => {
  const now = Date.now();
  for (const [ip, data] of ipRequestCounts.entries()) {
    if (now - data.startTime > WINDOW_MS) {
      ipRequestCounts.delete(ip);
    }
  }
}, 60 * 1000);

const rateLimiter = (req, res, next) => {
  const ip = req.ip;
  const now = Date.now();

  if (!ipRequestCounts.has(ip)) {
    ipRequestCounts.set(ip, { count: 1, startTime: now });
    return next();
  }

  const data = ipRequestCounts.get(ip);

  // Reset if window passed
  if (now - data.startTime > WINDOW_MS) {
    data.count = 1;
    data.startTime = now;
    return next();
  }

  // Increment count
  data.count++;

  // Check limit
  if (data.count > MAX_REQUESTS) {
    return res.status(429).json({
      error: 'Too many requests, please try again later.',
      retryAfter: Math.ceil((data.startTime + WINDOW_MS - now) / 1000)
    });
  }

  next();
};

// Apply rate limiter to all API routes
app.use('/api/', rateLimiter);

function maintenanceRate() {
  const v = Number(process.env.MAINTENANCE_RATE);
  return Number.isFinite(v) && v >= 0 ? v : 0.10;
}

function getTermDiscountRate(years) {
  // 2-year minimum (no discount)
  if (years === 2) {
    return 0;
  }
  // 3-year gets 5% discount
  if (years === 3) {
    const v = Number(process.env.TERM_DISCOUNT_Y3);
    return Number.isFinite(v) && v >= 0 ? v : 0.05;
  }
  // 4-year gets 10% discount
  if (years === 4) {
    const v = Number(process.env.TERM_DISCOUNT_Y4);
    return Number.isFinite(v) && v >= 0 ? v : 0.10;
  }
  return 0;
}

function getUpfrontDiscountRate() {
  if (process.env.UPFRONT_DISCOUNT_APPLIES === 'true') {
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

app.get("/api/price", (_req, res) => {
  res.json({
    message: "TT Pricing API",
    version: "v1.1",
    method: "POST",
    endpoint: "/api/price",
    body: { msu: 890 },
  });
});

app.post("/api/price", (req, res) => {
  const { msu = 0, term = 2, ttsql = false, vsam = false } = req.body || {};
  const m = Number(msu) || 0;
  const contractTerm = Number(term) || 2;

  if (m < 1 || m > 2_000_000) {
    return res.status(400).json({ error: "invalid msu" });
  }

  if (![2, 3, 4].includes(contractTerm)) {
    return res.status(400).json({ error: "invalid term, must be 2, 3, or 4" });
  }

  // Excel parity: calculate base price from progressive tiers
  let baseRaw = progressive(m);

  // Apply module uplifts to base price
  if (ttsql) {
    baseRaw *= 1.20; // +20% for TT SQL
  }
  if (vsam) {
    baseRaw *= 1.15; // +15% for VSAM
  }

  const base = Math.round(baseRaw);
  const mRate = maintenanceRate();
  const maintenance = Math.round(base * mRate);
  const yearly = base + maintenance; // Annual cost

  // Placeholders for future features
  const upliftCOI = 0;
  const partnerDiscount = 0;
  const upfrontDiscountRate = getUpfrontDiscountRate();

  // Calculate breakdown for 2, 3, and 4 year terms
  const terms = [2, 3, 4].map(years => {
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

  // Get values for the selected term (terms array is [2,3,4], so index = term - 2)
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
});

const PORT = process.env.PORT || 8787;
app.listen(PORT, () => {
  console.log(`TT pricing API listening on ${PORT}`);
  console.log('Version 4.5 Loaded');
});
