/**
 * System Design Project - Backend Server
 * Features: URL Shortener + Rate Limiter + Scalable Architecture
 */

const http = require("http");
const crypto = require("crypto");

// ─────────────────────────────────────────────
// IN-MEMORY STORES (simulates Redis + DB)
// ─────────────────────────────────────────────
const urlStore = new Map();      // shortCode → { longUrl, clicks, createdAt }
const rateLimiter = new Map();   // ip → { count, windowStart }

// ─────────────────────────────────────────────
// CONFIG
// ─────────────────────────────────────────────
const CONFIG = {
  PORT: 3000,
  RATE_LIMIT: 10,          // max requests per window
  RATE_WINDOW_MS: 60000,   // 1 minute window
  BASE_URL: "http://localhost:3000",
  CODE_LENGTH: 6,
};

// ─────────────────────────────────────────────
// RATE LIMITER (Token Bucket / Fixed Window)
// ─────────────────────────────────────────────
function checkRateLimit(ip) {
  const now = Date.now();
  const entry = rateLimiter.get(ip);

  if (!entry || now - entry.windowStart > CONFIG.RATE_WINDOW_MS) {
    rateLimiter.set(ip, { count: 1, windowStart: now });
    return { allowed: true, remaining: CONFIG.RATE_LIMIT - 1, resetIn: CONFIG.RATE_WINDOW_MS };
  }

  if (entry.count >= CONFIG.RATE_LIMIT) {
    const resetIn = CONFIG.RATE_WINDOW_MS - (now - entry.windowStart);
    return { allowed: false, remaining: 0, resetIn };
  }

  entry.count++;
  return {
    allowed: true,
    remaining: CONFIG.RATE_LIMIT - entry.count,
    resetIn: CONFIG.RATE_WINDOW_MS - (now - entry.windowStart),
  };
}

// ─────────────────────────────────────────────
// URL SHORTENER
// ─────────────────────────────────────────────
function generateCode(url) {
  return crypto
    .createHash("sha256")
    .update(url + Date.now())
    .digest("base64")
    .replace(/[^a-zA-Z0-9]/g, "")
    .slice(0, CONFIG.CODE_LENGTH);
}

function shortenUrl(longUrl) {
  // Validate URL
  try { new URL(longUrl); } catch { return { error: "Invalid URL" }; }

  // Check for existing
  for (const [code, data] of urlStore.entries()) {
    if (data.longUrl === longUrl) {
      return { shortUrl: `${CONFIG.BASE_URL}/${code}`, code, existing: true };
    }
  }

  const code = generateCode(longUrl);
  urlStore.set(code, { longUrl, clicks: 0, createdAt: new Date().toISOString() });
  return { shortUrl: `${CONFIG.BASE_URL}/${code}`, code, existing: false };
}

// ─────────────────────────────────────────────
// HELPERS
// ─────────────────────────────────────────────
function getClientIp(req) {
  return (
    req.headers["x-forwarded-for"]?.split(",")[0] ||
    req.socket.remoteAddress ||
    "unknown"
  );
}

function jsonResponse(res, status, data, headers = {}) {
  const body = JSON.stringify(data, null, 2);
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    ...headers,
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", () => {
      try { resolve(JSON.parse(body)); }
      catch { resolve({}); }
    });
    req.on("error", reject);
  });
}

// ─────────────────────────────────────────────
// ROUTER
// ─────────────────────────────────────────────
async function handleRequest(req, res) {
  const ip = getClientIp(req);
  const url = new URL(req.url, `http://localhost`);
  const path = url.pathname;
  const method = req.method;

  // CORS preflight
  if (method === "OPTIONS") {
    res.writeHead(204, {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
    });
    return res.end();
  }

  // Rate limit check (skip for redirect & stats)
  const skipRateLimit = path.match(/^\/[a-zA-Z0-9]{6}$/) && method === "GET";
  const rl = checkRateLimit(ip);
  const rlHeaders = {
    "X-RateLimit-Limit": CONFIG.RATE_LIMIT,
    "X-RateLimit-Remaining": rl.remaining,
    "X-RateLimit-Reset": Math.ceil(rl.resetIn / 1000),
  };

  if (!skipRateLimit && !rl.allowed) {
    return jsonResponse(res, 429, {
      error: "Rate limit exceeded",
      retryAfterSeconds: Math.ceil(rl.resetIn / 1000),
    }, rlHeaders);
  }

  // ── POST /shorten ──────────────────────────
  if (method === "POST" && path === "/shorten") {
    const body = await readBody(req);
    const { url: longUrl } = body;

    if (!longUrl) {
      return jsonResponse(res, 400, { error: "url is required" }, rlHeaders);
    }

    const result = shortenUrl(longUrl);
    if (result.error) {
      return jsonResponse(res, 400, { error: result.error }, rlHeaders);
    }

    return jsonResponse(res, 201, {
      shortUrl: result.shortUrl,
      code: result.code,
      longUrl,
      existing: result.existing,
      rateLimit: { remaining: rl.remaining, resetIn: Math.ceil(rl.resetIn / 1000) },
    }, rlHeaders);
  }

  // ── GET /stats ─────────────────────────────
  if (method === "GET" && path === "/stats") {
    const allUrls = Array.from(urlStore.entries()).map(([code, data]) => ({
      code,
      shortUrl: `${CONFIG.BASE_URL}/${code}`,
      longUrl: data.longUrl,
      clicks: data.clicks,
      createdAt: data.createdAt,
    }));

    return jsonResponse(res, 200, {
      totalUrls: urlStore.size,
      totalClicks: allUrls.reduce((s, u) => s + u.clicks, 0),
      urls: allUrls,
      rateLimit: { limit: CONFIG.RATE_LIMIT, windowMs: CONFIG.RATE_WINDOW_MS },
    });
  }

  // ── GET /:code (redirect) ──────────────────
  const match = path.match(/^\/([a-zA-Z0-9]{6})$/);
  if (method === "GET" && match) {
    const code = match[1];
    const entry = urlStore.get(code);

    if (!entry) {
      return jsonResponse(res, 404, { error: "Short URL not found" });
    }

    entry.clicks++;
    res.writeHead(302, { Location: entry.longUrl });
    return res.end();
  }

  // ── GET /health ────────────────────────────
  if (method === "GET" && path === "/health") {
    return jsonResponse(res, 200, {
      status: "ok",
      uptime: process.uptime(),
      urls: urlStore.size,
      timestamp: new Date().toISOString(),
    });
  }

  // ── 404 ────────────────────────────────────
  jsonResponse(res, 404, { error: "Not found" });
}

// ─────────────────────────────────────────────
// START
// ─────────────────────────────────────────────
const server = http.createServer(handleRequest);

server.listen(CONFIG.PORT, () => {
  console.log(`\n🚀 System Design Project Server`);
  console.log(`   URL: http://localhost:${CONFIG.PORT}`);
  console.log(`   Rate Limit: ${CONFIG.RATE_LIMIT} req / ${CONFIG.RATE_WINDOW_MS / 1000}s`);
  console.log(`\nEndpoints:`);
  console.log(`  POST /shorten      - Shorten a URL`);
  console.log(`  GET  /:code        - Redirect to original URL`);
  console.log(`  GET  /stats        - View all URLs & click stats`);
  console.log(`  GET  /health       - Health check\n`);
});

module.exports = server;
