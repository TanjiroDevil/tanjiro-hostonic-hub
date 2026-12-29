/*
 * Shared code for the admin endpoints. Not a plugin: the dispatcher skips any
 * file whose name starts with "_", so this file never shows up in /api/list.
 *
 * Everything here needs the Admin SDK, which needs FIREBASE_SERVICE_ACCOUNT.
 * When that variable is missing the module still loads: admin endpoints answer
 * 503 with a clear message and the rest of the API is untouched.
 */
const ADMIN = require("./admin-email.json");
const ADMIN_EMAIL = String(ADMIN.email || "").toLowerCase();

const TOOLS_TTL_MS = 30000;
const CONFIG_COLLECTION = "config";
const CONFIG_DOC = "tools";
const USERS_COLLECTION = "users";

let db = null;
let triedInit = false;
let initError = "";

function httpError(status, message, extra) {
  const err = new Error(message);
  err.status = status;
  if (extra) Object.assign(err, extra);
  return err;
}

// The service account comes in as one JSON string in an env var. A malformed
// value must not crash the whole function, so it is parsed defensively.
function credentialsFromEnv() {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!raw || !String(raw).trim()) {
    initError = initError || "FIREBASE_SERVICE_ACCOUNT is not set";
    return null;
  }
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && parsed.private_key && parsed.client_email) return parsed;
    initError = "FIREBASE_SERVICE_ACCOUNT is missing private_key or client_email";
    return null;
  } catch {
    initError = "FIREBASE_SERVICE_ACCOUNT is not valid JSON";
    return null;
  }
}

// firebase-admin 14 only exposes the modular entry points: the package root has
// no credential, firestore or auth, so each piece comes from its own subpath.
function getAdminSdk() {
  try {
    const app = require("firebase-admin/app");
    const firestore = require("firebase-admin/firestore");
    const auth = require("firebase-admin/auth");
    return {
      initializeApp: app.initializeApp,
      cert: app.cert,
      getApps: app.getApps,
      getFirestore: firestore.getFirestore,
      getAuth: auth.getAuth,
    };
  } catch (err) {
    initError = initError || `firebase-admin is not installed (${err && err.message ? err.message : err})`;
    return null;
  }
}

function getDb() {
  if (db) return db;
  if (triedInit) return null;
  triedInit = true;
  const creds = credentialsFromEnv();
  if (!creds) return null;
  const admin = getAdminSdk();
  if (!admin) return null;
  try {
    const existing = admin.getApps ? admin.getApps() : [];
    if (!existing.length) {
      admin.initializeApp({ credential: admin.cert(creds) });
    }
    db = admin.getFirestore();
  } catch (err) {
    initError = `Admin SDK init failed: ${err && err.message ? err.message : err}`;
    db = null;
  }
  return db;
}

function notConfigured() {
  return httpError(
    503,
    "The admin API is not configured yet. Set FIREBASE_SERVICE_ACCOUNT in the hosting environment and redeploy.",
    { error: "ADMIN_NOT_CONFIGURED", detail: initError || undefined }
  );
}

/*
 * One gate for every admin call: the caller sends the Firebase ID token of the
 * signed-in user, and the account behind it must be the admin address. The
 * browser-side check is only a convenience; this is the real one.
 */
async function verifyAdmin(req) {
  const database = getDb();
  if (!database) throw notConfigured();
  const header = String((req && req.headers && req.headers.authorization) || "");
  const match = /^Bearer\s+(.+)$/i.exec(header);
  if (!match) throw httpError(401, "Send a Firebase ID token: Authorization: Bearer <token>.", { error: "NO_TOKEN" });
  const admin = getAdminSdk();
  let decoded;
  try {
    decoded = await admin.getAuth().verifyIdToken(match[1].trim());
  } catch {
    throw httpError(401, "That token is not valid or has expired. Sign in again.", { error: "BAD_TOKEN" });
  }
  const email = String(decoded.email || "").toLowerCase();
  if (email !== ADMIN_EMAIL) throw httpError(403, "This account is not the admin.", { error: "NOT_ADMIN" });
  return { uid: decoded.uid, email };
}

// Vercel parses JSON bodies for Node functions, but a plain Node server does
// not, so both shapes are handled here.
async function readJsonBody(req) {
  const body = req && req.body;
  if (body && typeof body === "object" && !Buffer.isBuffer(body)) return body;
  if (typeof body === "string" && body.trim()) {
    try {
      return JSON.parse(body);
    } catch {
      throw httpError(400, "The request body must be JSON.", { error: "BAD_BODY" });
    }
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 65536) throw httpError(413, "The request body is too large.", { error: "BODY_TOO_LARGE" });
    chunks.push(chunk);
  }
  const text = Buffer.concat(chunks).toString("utf8").trim();
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    throw httpError(400, "The request body must be JSON.", { error: "BAD_BODY" });
  }
}

// ---- tool toggles -------------------------------------------------------
// Stored in config/tools as { tools: { "<endpoint path>": { enabled: bool } } }.
// Only the Admin SDK reads and writes it, so the security rules can keep the
// whole config collection closed to browsers.
let cache = { at: 0, map: null };
let fetcher = readToolsFromFirestore;

async function readToolsFromFirestore() {
  const database = getDb();
  if (!database) return {};
  const snap = await database.collection(CONFIG_COLLECTION).doc(CONFIG_DOC).get();
  const data = snap.exists ? snap.data() : null;
  const raw = (data && data.tools) || {};
  const map = {};
  for (const [id, value] of Object.entries(raw)) {
    map[id] = value && typeof value === "object" ? value.enabled !== false : value !== false;
  }
  return map;
}

async function toolsMap(force) {
  const now = Date.now();
  if (!force && cache.map && now - cache.at < TOOLS_TTL_MS) return cache.map;
  const map = await fetcher();
  cache = { at: now, map };
  return map;
}

/*
 * Called by the dispatcher before a plugin runs. A missing entry means enabled,
 * so a fresh install with no config behaves exactly as before. Any failure here
 * falls back to enabled: a config problem must not take the API down.
 */
async function isToolEnabled(endpointPath) {
  try {
    const map = await toolsMap(false);
    return map[endpointPath] !== false;
  } catch (err) {
    console.error("[admin] tool toggle read failed:", err && err.message ? err.message : err);
    return true;
  }
}

async function setToolEnabled(id, enabled) {
  const database = getDb();
  if (!database) throw notConfigured();
  const ref = database.collection(CONFIG_COLLECTION).doc(CONFIG_DOC);
  await ref.set(
    {
      tools: { [id]: { enabled: !!enabled } },
      updatedAt: new Date().toISOString(),
    },
    { merge: true }
  );
  cache = { at: 0, map: null };
  return { id, enabled: !!enabled };
}

async function listTools() {
  const map = await toolsMap(true);
  return map;
}

// ---- users --------------------------------------------------------------
async function listUsers() {
  const database = getDb();
  if (!database) throw notConfigured();
  const snap = await database.collection(USERS_COLLECTION).get();
  const users = snap.docs.map((doc) => {
    const data = doc.data() || {};
    return {
      uid: doc.id,
      email: data.email || "",
      displayName: data.displayName || "",
      photoURL: data.photoURL || "",
      createdAt: data.createdAt || "",
      lastLoginAt: data.lastLoginAt || "",
      isAdmin: data.isAdmin === true,
    };
  });
  users.sort((a, b) => String(b.lastLoginAt || b.createdAt).localeCompare(String(a.lastLoginAt || a.createdAt)));
  return users;
}

async function deleteUser(uid) {
  const database = getDb();
  if (!database) throw notConfigured();
  const id = String(uid || "").trim();
  if (!id) throw httpError(400, "uid is required.", { error: "MISSING_UID" });
  await database.collection(USERS_COLLECTION).doc(id).delete();
  return { uid: id, deleted: true };
}

async function setUserAdmin(uid, isAdmin) {
  const database = getDb();
  if (!database) throw notConfigured();
  const id = String(uid || "").trim();
  if (!id) throw httpError(400, "uid is required.", { error: "MISSING_UID" });
  await database.collection(USERS_COLLECTION).doc(id).set({ isAdmin: !!isAdmin }, { merge: true });
  return { uid: id, isAdmin: !!isAdmin };
}

// Test hooks: swap the Firestore read and reset the cache without a network.
function _setFetcherForTests(fn) {
  fetcher = fn;
  cache = { at: 0, map: null };
}
function _resetForTests() {
  fetcher = readToolsFromFirestore;
  cache = { at: 0, map: null };
  db = null;
  triedInit = false;
  initError = "";
}

function sendError(res, err) {
  const status = err && err.status ? err.status : 500;
  res.status(status).json({
    success: false,
    error: (err && err.error) || "ADMIN_ERROR",
    message: (err && err.message) || "The admin request failed.",
    ...(err && err.detail ? { detail: err.detail } : {}),
  });
}

module.exports = {
  ADMIN_EMAIL,
  TOOLS_TTL_MS,
  getDb,
  verifyAdmin,
  readJsonBody,
  isToolEnabled,
  setToolEnabled,
  listTools,
  listUsers,
  deleteUser,
  setUserAdmin,
  sendError,
  httpError,
  _setFetcherForTests,
  _resetForTests,
};
