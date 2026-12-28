/*
 * Global rate limiter for the unified API
 * --------------------------------------
 * One layer in front of every /api route. The dispatcher calls this before it
 * looks at plugins, so any endpoint added or removed later is covered
 * automatically, exactly like the auto-catalog.
 *
 * Portability: this file is plain Node. No packages, no network calls, no
 * hosting-provider APIs and no required environment variables. It only reads
 * the request's headers and socket address, so it behaves the same on any
 * server: a VPS behind nginx, a plain `node server.js`, or a serverless
 * platform. Counters live in this process's memory.
 *
 * How it counts
 *   Fixed window per policy and per client IP. The window bucket is part of the
 *   key, so a counter can never outlive its window: there is no "expiry was
 *   never set" state that would lock a visitor out forever.
 *
 *   Counters are per process. On a single server (the usual VPS setup) that is
 *   exact. On a platform that runs several instances, each one counts on its
 *   own, so the effective ceiling is limit x running instances.
 *
 * Configuration (all optional, plain env vars)
 *   RATE_LIMIT_DISABLED=true                            switch the limiter off
 *   RATE_LIMIT_WINDOW_SEC=60                            window length in seconds
 *   RATE_LIMIT_DEFAULT=60  RATE_LIMIT_META=120  RATE_LIMIT_AI=30
 *   RATE_LIMIT_DOWNLOAD=30 RATE_LIMIT_SEARCH=40         per-policy request ceilings
 *   RATE_LIMIT_ALLOWLIST=1.2.3.4,5.6.7.8                IPs that skip the limiter
 */

const DEFAULT_WINDOW_SEC = 60;

const DEFAULT_POLICIES = {
  // /api, /api/list, /api/system-info: cheap reads the catalog page relies on.
  meta: { limit: 120, windowSec: DEFAULT_WINDOW_SEC },
  // AI endpoints are the expensive ones: they call an upstream model per request.
  ai: { limit: 30, windowSec: DEFAULT_WINDOW_SEC },
  // File and media downloads are heavy on bandwidth.
  download: { limit: 30, windowSec: DEFAULT_WINDOW_SEC },
  // Search scrapers fan out to external services.
  search: { limit: 40, windowSec: DEFAULT_WINDOW_SEC },
  // Any category that does not have its own policy yet.
  default: { limit: 60, windowSec: DEFAULT_WINDOW_SEC },
};

const POLICY_BY_CATEGORY = {
  ai: "ai",
  download: "download",
  search: "search",
};

// Reserved dispatcher routes that are not plugins.
const META_ROUTES = new Set(["list", "system-info"]);

const MEMORY_SWEEP_EVERY = 256;
const MEMORY_MAX_KEYS = 20000;

const memory = new Map();
let memoryOps = 0;

function readInt(name, fallback) {
  const raw = process.env[name];
  if (raw === undefined || raw === null || String(raw).trim() === "") return fallback;
  const value = Number(raw);
  return Number.isFinite(value) && value >= 1 ? Math.floor(value) : fallback;
}

function buildPolicies() {
  const windowSec = readInt("RATE_LIMIT_WINDOW_SEC", DEFAULT_WINDOW_SEC);
  const envNames = {
    meta: "RATE_LIMIT_META",
    ai: "RATE_LIMIT_AI",
    download: "RATE_LIMIT_DOWNLOAD",
    search: "RATE_LIMIT_SEARCH",
    default: "RATE_LIMIT_DEFAULT",
  };
  const policies = {};
  for (const [name, base] of Object.entries(DEFAULT_POLICIES)) {
    policies[name] = {
      limit: readInt(envNames[name], base.limit),
      windowSec,
    };
  }
  return policies;
}

const policies = buildPolicies();
const allowlist = new Set(
  String(process.env.RATE_LIMIT_ALLOWLIST || "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean)
);

function disabled() {
  const raw = String(process.env.RATE_LIMIT_DISABLED || "").trim().toLowerCase();
  return raw === "1" || raw === "true" || raw === "yes";
}

// The policy for a request path. Plugin routes inherit the policy of their
// category folder, so a new endpoint inside an existing category is covered
// without touching this file.
function policyNameForSlug(slug) {
  const first = String((slug && slug[0]) || "").toLowerCase();
  if (!first) return "meta";
  if (META_ROUTES.has(first)) return "meta";
  return POLICY_BY_CATEGORY[first] || "default";
}

// Collapse IPv6 to its /64 so a single client cannot rotate addresses inside
// its own block to get a fresh bucket.
function ipKey(address) {
  const raw = String(address || "").trim();
  if (!raw) return "unknown";
  if (!raw.includes(":")) return raw;
  const addr = raw.split("%")[0];
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(addr);
  if (mapped) return mapped[1];
  const head = addr.split(":").slice(0, 4).join(":");
  return head || addr;
}

// The address of the connection itself is the one thing a client cannot fake.
// Behind a reverse proxy that value is the proxy, so the forwarded headers are
// read too: a single-value header first, then the last hop of a forwarded-for
// chain, which is the hop our own proxy appended. The leading hops of that
// chain can be client supplied, so they are never trusted.
function clientIp(req) {
  const headers = (req && req.headers) || {};
  const single = (value) => String(value || "").split(",")[0].trim();
  const real = single(headers["x-real-ip"]);
  if (real) return real;
  const chain = String(headers["x-forwarded-for"] || "")
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
  if (chain.length) return chain[chain.length - 1];
  const socket = req && (req.socket || req.connection);
  return (socket && socket.remoteAddress) || "unknown";
}

function sweepMemory(now) {
  for (const [key, entry] of memory) {
    if (entry.resetAt <= now) memory.delete(key);
  }
  if (memory.size > MEMORY_MAX_KEYS) {
    // Map keeps insertion order; drop the oldest buckets first.
    const excess = memory.size - MEMORY_MAX_KEYS;
    let dropped = 0;
    for (const key of memory.keys()) {
      memory.delete(key);
      if (++dropped >= excess) break;
    }
  }
}

function countMemory(key, resetAt, now) {
  if (++memoryOps % MEMORY_SWEEP_EVERY === 0) sweepMemory(now);
  const entry = memory.get(key);
  if (!entry || entry.resetAt <= now) {
    memory.set(key, { count: 1, resetAt });
    return 1;
  }
  entry.count += 1;
  return entry.count;
}

/*
 * Count one request. Never throws: any internal failure returns a permissive
 * result so a limiter problem can not take the API down with it.
 */
function check(req, slug) {
  const policyName = policyNameForSlug(slug);
  const policy = policies[policyName] || policies.default;
  const windowSec = policy.windowSec;
  const now = Date.now();
  const resetAt = (Math.floor(now / 1000 / windowSec) + 1) * windowSec * 1000;
  const base = { policy: policyName, limit: policy.limit, windowSec, resetAt, store: "off" };

  if (disabled()) return { ...base, allowed: true, remaining: policy.limit };

  const ip = clientIp(req);
  if (allowlist.has(ip)) return { ...base, allowed: true, remaining: policy.limit, store: "allowlist" };

  const key = `hostonic:rl:${policyName}:${ipKey(ip)}:${Math.floor(now / 1000 / windowSec)}`;

  let count;
  try {
    count = countMemory(key, resetAt, now);
  } catch (err) {
    console.error("[ratelimit] counter failed:", err && err.message ? err.message : err);
    return { ...base, allowed: true, remaining: policy.limit };
  }

  return {
    ...base,
    store: "memory",
    count,
    allowed: count <= policy.limit,
    remaining: Math.max(0, policy.limit - count),
  };
}

function applyHeaders(res, result) {
  if (!res || typeof res.setHeader !== "function" || !result) return;
  res.setHeader("X-RateLimit-Limit", String(result.limit));
  res.setHeader("X-RateLimit-Remaining", String(result.remaining));
  res.setHeader("X-RateLimit-Reset", String(Math.ceil(result.resetAt / 1000)));
  res.setHeader("X-RateLimit-Policy", result.policy);
  res.setHeader("X-RateLimit-Store", result.store);
}

function rejectionBody(result, retryAfterSec) {
  return {
    success: false,
    error: "RATE_LIMITED",
    message: `Too many requests. This API allows ${result.limit} requests per ${result.windowSec}s for ${result.policy} endpoints. Try again in ${retryAfterSec}s.`,
    limit: result.limit,
    windowSec: result.windowSec,
    retryAfterSec,
  };
}

// Small status view for /api/system-info, so the active setup is visible
// without digging through environment variables.
function describe() {
  return {
    enabled: !disabled(),
    store: "memory",
    windowSec: policies.default.windowSec,
    allowlistSize: allowlist.size,
    policies: Object.fromEntries(
      Object.entries(policies).map(([name, policy]) => [name, policy.limit])
    ),
  };
}

module.exports = { check, applyHeaders, rejectionBody, clientIp, policyNameForSlug, describe, policies };
