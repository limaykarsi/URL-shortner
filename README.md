# System Design Project — URL Shortener

> Mini System Design: URL Shortener + Rate Limiter + Scalable Backend

---

## 🏗️ Architecture

```
Client (Browser)
    │  HTTP Request
    ▼
Rate Limiter        ← Fixed Window Counter (in-memory HashMap)
    │  Allowed
    ▼
API Server          ← Node.js HTTP server (no frameworks)
    │  Read/Write
    ▼
URL Store           ← In-memory Map (simulates Redis/DB)
    │  302 Redirect
    ▼
Long URL (Destination)
```

---

## 🚀 Quick Start

### Prerequisites
- Node.js v18+

### Run the Backend

```bash
# Start the server
node backend/server.js

# Or with auto-reload (Node 18+)
node --watch backend/server.js
```

Server starts at: `http://localhost:3000`

### Open the Frontend

Just open `frontend/public/index.html` in your browser.
*(Or use Live Server in VS Code)*

---

## 📡 API Reference

### POST /shorten
Shorten a long URL.

**Request:**
```json
{ "url": "https://example.com/very/long/path" }
```

**Response:**
```json
{
  "shortUrl": "http://localhost:3000/aB3xYz",
  "code": "aB3xYz",
  "longUrl": "https://example.com/very/long/path",
  "existing": false,
  "rateLimit": { "remaining": 9, "resetIn": 58 }
}
```

---

### GET /:code
Redirects to the original URL (HTTP 302).

```
GET http://localhost:3000/aB3xYz
→ 302 https://example.com/very/long/path
```

---

### GET /stats
Returns all stored URLs and click counts.

```json
{
  "totalUrls": 3,
  "totalClicks": 12,
  "urls": [
    {
      "code": "aB3xYz",
      "shortUrl": "http://localhost:3000/aB3xYz",
      "longUrl": "https://...",
      "clicks": 5,
      "createdAt": "2026-01-01T00:00:00.000Z"
    }
  ]
}
```

---

### GET /health
Health check endpoint.

```json
{ "status": "ok", "uptime": 42.5, "urls": 3 }
```

---

## 🛡️ Rate Limiter

Algorithm: **Fixed Window Counter**

| Parameter | Value |
|-----------|-------|
| Limit | 10 requests |
| Window | 60 seconds |
| Key | Client IP |
| Storage | In-memory HashMap |

**Response Headers:**
```
X-RateLimit-Limit: 10
X-RateLimit-Remaining: 7
X-RateLimit-Reset: 45
```

When exceeded → `429 Too Many Requests`

---

## 📁 File Structure

```
system-design-project/
├── backend/
│   └── server.js        ← API server (URL shortener + rate limiter)
├── frontend/
│   └── public/
│       └── index.html   ← Dashboard UI
├── package.json
└── README.md
```

---

## 🧠 System Design Concepts

- **Hash-based short codes** — SHA-256 → base64 → 6 chars
- **Idempotency** — Same long URL always returns same short code
- **Click tracking** — Counter incremented on each redirect
- **Rate limiting** — Protects against abuse (fixed window algo)
- **Separation of concerns** — Routing, rate limiting, storage are separate layers
