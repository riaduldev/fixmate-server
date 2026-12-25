import { ApiResponse } from "../utils/ApiResponse.js";

/**
 * Minimal fixed-window rate limiter (no extra dependency).
 *
 * Limits each client IP to `max` requests per `windowMs` across the API.
 * State is in-memory per process/instance — on serverless hosts this is
 * best-effort (each warm instance counts separately) but still blunts
 * brute-force, scraping and accidental loops. The Stripe webhook is
 * exempt: Stripe retries must never be throttled, and it is protected by
 * signature verification instead.
 */
const WINDOW_MS = 60_000;
const MAX_REQUESTS = 300;

const hits = new Map();

function sweep(now) {
  if (hits.size < 10000) return;
  for (const [key, entry] of hits) {
    if (now >= entry.resetAt) hits.delete(key);
  }
}

export function rateLimiter(req, res, next) {
  if (req.path === "/payments/webhook" || req.originalUrl?.startsWith("/api/payments/webhook")) {
    return next();
  }

  const now = Date.now();
  const ip = req.ip || req.socket?.remoteAddress || "unknown";

  let entry = hits.get(ip);
  if (!entry || now >= entry.resetAt) {
    entry = { count: 0, resetAt: now + WINDOW_MS };
    hits.set(ip, entry);
    sweep(now);
  }
  entry.count += 1;

  if (entry.count > MAX_REQUESTS) {
    res.setHeader("Retry-After", String(Math.ceil((entry.resetAt - now) / 1000)));
    return res
      .status(429)
      .json(new ApiResponse(429, "Too many requests. Please try again shortly."));
  }
  return next();
}
