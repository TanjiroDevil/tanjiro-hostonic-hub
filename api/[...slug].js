/*
 * Unified API Dispatcher
 * ----------------------
 * لماذا دالة واحدة؟ خطة Vercel Hobby محدودة بـ 12 serverless functions.
 * بدل أن يحتل كل endpoint دالة مستقلة، نوجّه كل طلبات /api/* لهذه الدالة
 * التي تبني registry داخلي للـ plugins من الملفات الموجودة عند كل طلب
 * ثم توجّه الطلب يدوياً إلى الـ handler المناسب من /plugins.
 */

const fs = require("fs");
const path = require("path");
const rateLimit = require("./ratelimit");

// Tool on/off switches live in the admin lib. If that file is ever missing the
// dispatcher keeps working and every endpoint stays enabled.
let adminLib = null;
try {
  adminLib = require(path.join(process.cwd(), "plugins", "admin", "_lib.js"));
} catch {
  adminLib = null;
}

const PLUGINS_DIR = path.join(process.cwd(), "plugins");

const BOOT_TIME = Date.now();

function pluginFiles(directory) {
  if (!fs.existsSync(directory)) return [];
  let entries;
  try {
    entries = fs.readdirSync(directory, { withFileTypes: true });
  } catch (err) {
    console.error(`[dispatcher] cannot read ${directory}:`, err && err.message ? err.message : err);
    return [];
  }
  return entries
    .sort((a, b) => a.name.localeCompare(b.name))
    .flatMap((entry) => {
      const full = path.join(directory, entry.name);
      // A file starting with "_" is shared code for the plugins next to it, not
      // an endpoint, so it is never registered and never reported as skipped.
      return entry.isDirectory() ? pluginFiles(full)
        : entry.isFile() && entry.name.endsWith(".js") && !entry.name.startsWith("_") ? [full] : [];
    });
}

function relativeName(full) {
  return path.relative(PLUGINS_DIR, full).split(path.sep).join("/");
}

function firstLine(value) {
  const text = String(value === undefined || value === null ? "" : value).trim();
  const line = text.split("\n")[0] || "Unknown error";
  return line.length > 160 ? `${line.slice(0, 157)}...` : line;
}

// The folder a plugin lives in IS its category: plugins/ai/gemini.js is "ai".
// Adding plugins/<new-category>/anything.js publishes that category with no
// other edit anywhere. A plugin sitting directly in plugins/ has no folder to
// name it, so it falls into "general".
const FALLBACK_CATEGORY = "general";

function categorySlug(name) {
  const slug = String(name || "")
    .normalize("NFC")
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "");
  return slug || FALLBACK_CATEGORY;
}

function categoryForFile(full) {
  const segments = path.relative(PLUGINS_DIR, full).split(path.sep).filter(Boolean);
  return segments.length < 2 ? FALLBACK_CATEGORY : categorySlug(segments[0]);
}

function metadataProblem(mod) {
  if (!mod || typeof mod.handler !== "function") return "No handler exported";
  const missing = ["name", "method", "path", "description"]
    .find((key) => typeof mod[key] !== "string" || !mod[key].trim());
  if (missing) return `Missing or empty "${missing}"`;
  if (!/^\/api\/[A-Za-z0-9_./-]+$/.test(mod.path)) return `Invalid path "${mod.path}"`;
  if (!["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD"].includes(mod.method)) return `Unsupported method "${mod.method}"`;
  if (!Array.isArray(mod.parameters)) return 'Missing "parameters" array';
  const bad = mod.parameters.find((p) =>
    !p || typeof p.name !== "string" || !p.name.trim() ||
    typeof p.required !== "boolean" || typeof p.description !== "string");
  if (bad) return 'Invalid entry in "parameters"';
  return null;
}

/*
 * One bad plugin file must never take the whole catalog down: a file that
 * throws while loading (syntax error, unknown identifier, missing dependency),
 * exports incomplete metadata, or repeats a route is skipped and reported,
 * and every other plugin keeps working.
 */
function loadRegistry() {
  const registry = Object.create(null);
  const routes = new Map();
  const skipped = [];
  const skip = (full, reason) => {
    const file = relativeName(full);
    skipped.push({ file, reason: firstLine(reason) });
    console.error(`[dispatcher] skipped plugin ${file}: ${firstLine(reason)}`);
  };
  for (const full of pluginFiles(PLUGINS_DIR)) {
    let mod;
    try {
      // Rescan files AND exports, including on warm serverless invocations.
      delete require.cache[require.resolve(full)];
      mod = require(full);
    } catch (err) {
      skip(full, err && err.message ? err.message : err);
      continue;
    }
    const problem = metadataProblem(mod);
    if (problem) {
      skip(full, problem);
      continue;
    }
    const key = `${mod.method} ${mod.path}`;
    if (routes.has(key)) {
      skip(full, `Duplicate route ${key}, already served by ${routes.get(key)}`);
      continue;
    }
    routes.set(key, relativeName(full));
    // The folder wins over any category a plugin file declares itself.
    const category = categoryForFile(full);
    if (!registry[category]) registry[category] = Object.create(null);
    registry[category][key] = {
      name: mod.name, category, method: mod.method, path: mod.path,
      description: mod.description,
      parameters: mod.parameters.map(({ name, required, description }) => ({ name, required, description })),
      handler: mod.handler,
    };
  }
  return { registry, skipped };
}

function publicList(registry) {
  const out = Object.create(null);
  for (const [cat, items] of Object.entries(registry)) {
    out[cat] = Object.values(items).map((p) => ({
      name: p.name,
      category: p.category,
      method: p.method,
      description: p.description,
      parameters: p.parameters,
      path: p.path,
    }));
  }
  return out;
}

function setCors(res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, HEAD, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
  res.setHeader(
    "Access-Control-Expose-Headers",
    "X-RateLimit-Limit, X-RateLimit-Remaining, X-RateLimit-Reset, X-RateLimit-Policy, Retry-After"
  );
  res.setHeader("X-Powered-By", "Hostonic");
}

function parseSlug(req) {
  // Vercel: req.query.slug = ['ai','gemini']
  if (req.query && req.query.slug) {
    return Array.isArray(req.query.slug)
      ? req.query.slug
      : String(req.query.slug).split("/");
  }
  // Fallback: from URL
  try {
    const u = new URL(req.url, "http://x");
    const parts = u.pathname.replace(/^\/+|\/+$/g, "").split("/");
    if (parts[0] === "api") parts.shift();
    return parts;
  } catch {
    return [];
  }
}

module.exports = async function handler(req, res) {
  setCors(res);
  if (req.method === "OPTIONS") {
    res.statusCode = 200;
    return res.end();
  }

  const slug = parseSlug(req).filter(Boolean);

  // Global rate limit: one layer in front of every route, before any plugin
  // runs. A limiter failure must never take an endpoint down, so errors here
  // are logged and the request continues.
  let limit = null;
  try {
    limit = await rateLimit.check(req, slug);
  } catch (err) {
    console.error("[dispatcher] rate limiter error:", err && err.message ? err.message : err);
  }
  if (limit) {
    rateLimit.applyHeaders(res, limit);
    if (!limit.allowed) {
      const retryAfterSec = Math.max(1, Math.ceil((limit.resetAt - Date.now()) / 1000));
      res.statusCode = 429;
      res.setHeader("Retry-After", String(retryAfterSec));
      res.setHeader("Cache-Control", "no-store, max-age=0");
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      return res.end(JSON.stringify(rateLimit.rejectionBody(limit, retryAfterSec)));
    }
  }

  let registry;
  let skipped;
  try {
    ({ registry, skipped } = loadRegistry());
  } catch (err) {
    console.error("[dispatcher] registry error:", err.message);
    res.statusCode = 500;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    return res.end(JSON.stringify({ success: false, error: "PLUGIN_REGISTRY_ERROR", message: "Unable to load plugin catalog. Check plugin metadata and server logs." }));
  }

  // /api/list
  if (slug.length === 1 && slug[0] === "list") {
    res.setHeader("Cache-Control", "no-store, max-age=0");
    if (req.method !== "GET") {
      res.statusCode = 405;
      res.setHeader("Allow", "GET");
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      return res.end(JSON.stringify({ success: false, error: "METHOD_NOT_ALLOWED" }));
    }
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.statusCode = 200;
    return res.end(
      JSON.stringify(
        {
          success: true,
          totalEndpoints: Object.values(registry).reduce(
            (n, c) => n + Object.keys(c).length,
            0
          ),
          categories: publicList(registry),
          // Only present when a file could not be used, so the normal response
          // shape stays exactly as it was.
          ...(skipped.length ? { skipped } : {}),
        },
        null,
        2
      )
    );
  }

  // /api/system-info
  if (slug.length === 1 && slug[0] === "system-info") {
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.statusCode = 200;
    const mem = process.memoryUsage();
    return res.end(
      JSON.stringify(
        {
          success: true,
          node: process.version,
          platform: process.platform,
          uptimeSec: Math.round((Date.now() - BOOT_TIME) / 1000),
          processUptimeSec: Math.round(process.uptime()),
          memory: {
            rssMB: +(mem.rss / 1024 / 1024).toFixed(2),
            heapUsedMB: +(mem.heapUsed / 1024 / 1024).toFixed(2),
            heapTotalMB: +(mem.heapTotal / 1024 / 1024).toFixed(2),
          },
          totalEndpoints: Object.values(registry).reduce(
            (n, c) => n + Object.keys(c).length,
            0
          ),
          rateLimit: rateLimit.describe(),
          plugins: { skipped },
        },
        null,
        2
      )
    );
  }

  // /api/{category}/{name}
  if (slug.length >= 1) {
    const requestPath = `/api/${slug.join("/")}`;
    const matches = Object.values(registry).flatMap((items) => Object.values(items))
      .filter((item) => item.path === requestPath);
    const ep = matches.find((item) => item.method === req.method);
    if (!ep) {
      // Opening a write-only endpoint in a browser should explain how to call
      // it instead of answering with a bare 405.
      if (req.method === "GET" && matches.length) {
        const doc = matches[0];
        res.setHeader("Cache-Control", "no-store, max-age=0");
        res.setHeader("Content-Type", "application/json; charset=utf-8");
        res.statusCode = 200;
        return res.end(
          JSON.stringify(
            {
              name: doc.name,
              status: "Online",
              method: doc.method,
              path: doc.path,
              description: doc.description,
              parameters: doc.parameters,
              usage: `${doc.method} ${doc.path}`,
            },
            null,
            2
          )
        );
      }
      res.statusCode = matches.length ? 405 : 404;
      if (matches.length) res.setHeader("Allow", matches.map((item) => item.method).join(", "));
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      return res.end(
        JSON.stringify({
          success: false,
          error: matches.length ? "METHOD_NOT_ALLOWED" : "ENDPOINT_NOT_FOUND",
          message: matches.length ? `Unsupported method for ${requestPath}` : `No endpoint registered at ${requestPath}`,
        })
      );
    }

    // A tool the admin switched off answers 403 before it runs. Admin endpoints
    // are never gated, so the switch itself stays reachable.
    if (adminLib && typeof adminLib.isToolEnabled === "function" && !ep.path.startsWith("/api/admin/")) {
      const enabled = await adminLib.isToolEnabled(ep.path);
      if (!enabled) {
        res.statusCode = 403;
        res.setHeader("Cache-Control", "no-store, max-age=0");
        res.setHeader("Content-Type", "application/json; charset=utf-8");
        return res.end(
          JSON.stringify({
            success: false,
            error: "TOOL_DISABLED",
            message: "This tool is disabled by the admin.",
          })
        );
      }
    }

    try {
      // Normalize req.query for plugins
      if (!req.query || typeof req.query !== "object") {
        try {
          const u = new URL(req.url, "http://x");
          req.query = Object.fromEntries(u.searchParams.entries());
        } catch {
          req.query = {};
        }
      }
      return await ep.handler(req, res);
    } catch (err) {
      console.error(`[dispatcher] handler error ${requestPath}:`, err);
      res.statusCode = 500;
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      return res.end(
        JSON.stringify({
          success: false,
          error: "HANDLER_ERROR",
          message: err && err.message ? err.message : String(err),
        })
      );
    }
  }

  // Root /api → welcome
  res.statusCode = 200;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  return res.end(
    JSON.stringify(
      {
        success: true,
        message: "Hostonic Unified API",
        endpoints: ["/api/list", "/api/system-info", "/api/{category}/{name}"],
      },
      null,
      2
    )
  );
};
