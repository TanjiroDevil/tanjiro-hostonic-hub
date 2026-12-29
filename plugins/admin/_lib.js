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

// Test hooks: a fake Firestore or a fake Auth API can stand in for the real
// ones so the merge logic runs without network or credentials.
let dbOverride = null;
let authOverride = null;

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
  if (dbOverride) return dbOverride;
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
  let decoded;
  try {
    decoded = await authApi().verifyIdToken(match[1].trim());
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
// Firebase Auth is the source of truth for who has an account. Firestore only
// carries the extra fields this site adds (the admin flag), so the list is the
// Auth accounts merged with their profile document. An account with no
// document still appears, and a leftover document with no Auth account is
// kept and marked instead of being hidden.
const AUTH_PAGE_SIZE = 1000;
const AUTH_MAX_PAGES = 20; // 20k accounts is far past this site's size

function authApi() {
  if (authOverride) return authOverride;
  const admin = getAdminSdk();
  if (!admin) throw notConfigured();
  return admin.getAuth();
}

function isUserNotFound(err) {
  return !!err && (err.code === "auth/user-not-found" || err.status === 404);
}

async function getUserOrNull(id) {
  try {
    return await authApi().getUser(id);
  } catch (err) {
    if (isUserNotFound(err)) return null;
    throw err;
  }
}

function authAccount(record) {
  const meta = (record && record.metadata) || {};
  return {
    uid: record.uid,
    email: record.email || "",
    displayName: record.displayName || "",
    photoURL: record.photoURL || "",
    createdAt: meta.creationTime || "",
    lastLoginAt: meta.lastSignInTime || "",
    disabled: record.disabled === true,
    emailVerified: record.emailVerified === true,
    providers: (record.providerData || []).map((p) => p && p.providerId).filter(Boolean),
  };
}

// listUsers returns one page at a time; walk every page so the list is the
// whole project, not the first thousand accounts.
async function listAuthAccounts() {
  const api = authApi();
  const accounts = [];
  let pageToken;
  for (let page = 0; page < AUTH_MAX_PAGES; page++) {
    const result = await api.listUsers(AUTH_PAGE_SIZE, pageToken);
    for (const record of (result && result.users) || []) accounts.push(authAccount(record));
    pageToken = result && result.pageToken;
    if (!pageToken) break;
  }
  return accounts;
}

async function listUsers() {
  const database = getDb();
  if (!database) throw notConfigured();
  const [accounts, snap] = await Promise.all([
    listAuthAccounts(),
    database.collection(USERS_COLLECTION).get(),
  ]);
  const profiles = new Map();
  for (const doc of snap.docs) profiles.set(doc.id, doc.data() || {});

  const users = [];
  const seen = new Set();
  for (const account of accounts) {
    const profile = profiles.get(account.uid) || null;
    seen.add(account.uid);
    const email = account.email || (profile && profile.email) || "";
    users.push({
      ...account,
      email,
      displayName: account.displayName || (profile && profile.displayName) || "",
      photoURL: account.photoURL || (profile && profile.photoURL) || "",
      createdAt: account.createdAt || (profile && profile.createdAt) || "",
      lastLoginAt: account.lastLoginAt || (profile && profile.lastLoginAt) || "",
      isAdmin: !!((profile && profile.isAdmin === true) || String(email).toLowerCase() === ADMIN_EMAIL),
      isOwner: String(email).toLowerCase() === ADMIN_EMAIL,
      inAuth: true,
      inProfile: !!profile,
    });
  }
  for (const [uid, profile] of profiles) {
    if (seen.has(uid)) continue;
    const email = profile.email || "";
    users.push({
      uid,
      email,
      displayName: profile.displayName || "",
      photoURL: profile.photoURL || "",
      createdAt: profile.createdAt || "",
      lastLoginAt: profile.lastLoginAt || "",
      disabled: false,
      emailVerified: false,
      providers: [],
      isAdmin: profile.isAdmin === true,
      isOwner: String(email).toLowerCase() === ADMIN_EMAIL,
      inAuth: false,
      inProfile: true,
    });
  }

  users.sort((a, b) => String(b.lastLoginAt || b.createdAt).localeCompare(String(a.lastLoginAt || a.createdAt)));
  return {
    users,
    total: users.length,
    authTotal: accounts.length,
    profileOnly: users.length - accounts.length,
  };
}

/*
 * Deleting removes the Firebase Auth account and its profile document, which
 * is what "delete this user" means to someone looking at the list. Two guards
 * keep it deliberate: the admin account itself cannot be deleted here, and the
 * caller has to send the account's own email back as confirmation, so a stale
 * or wrong click cannot remove the wrong person.
 */
async function deleteUser(uid, confirmEmail) {
  const database = getDb();
  if (!database) throw notConfigured();
  const id = String(uid || "").trim();
  if (!id) throw httpError(400, "uid is required.", { error: "MISSING_UID" });

  const ref = database.collection(USERS_COLLECTION).doc(id);
  const account = await getUserOrNull(id);
  const snap = account ? null : await ref.get();
  const profile = snap && snap.exists ? snap.data() || {} : null;
  const email = String((account && account.email) || (profile && profile.email) || "").toLowerCase();

  if (email && email === ADMIN_EMAIL) {
    throw httpError(400, "The admin account cannot be deleted from the panel.", { error: "CANNOT_DELETE_ADMIN" });
  }
  const typed = String(confirmEmail || "").trim().toLowerCase();
  if (!typed || typed !== (email || id.toLowerCase())) {
    throw httpError(400, "Type the account email to confirm the deletion.", {
      error: "CONFIRM_REQUIRED",
      expect: email || id,
    });
  }

  await ref.delete();
  if (account) {
    try {
      await authApi().deleteUser(id);
    } catch (err) {
      if (!isUserNotFound(err)) throw err;
    }
  }
  return { uid: id, deletedFromAuth: !!account, deletedProfile: true };
}

/*
 * The admin flag lives in Firestore, so an account that never wrote a document
 * gets one here, filled from Auth, instead of a blank row. The configured
 * admin account cannot lose the flag.
 */
async function setUserAdmin(uid, isAdmin) {
  const database = getDb();
  if (!database) throw notConfigured();
  const id = String(uid || "").trim();
  if (!id) throw httpError(400, "uid is required.", { error: "MISSING_UID" });

  const account = await getUserOrNull(id);
  const email = String((account && account.email) || "").toLowerCase();
  if (isAdmin && !account) {
    throw httpError(404, "That account does not exist in Firebase Auth.", { error: "NO_ACCOUNT" });
  }
  if (!isAdmin && email === ADMIN_EMAIL) {
    throw httpError(400, "The admin account always keeps admin.", { error: "CANNOT_DEMOTE_ADMIN" });
  }

  const ref = database.collection(USERS_COLLECTION).doc(id);
  const snap = await ref.get();
  const payload = { isAdmin: !!isAdmin, updatedAt: new Date().toISOString() };
  if (!snap.exists && account) {
    const meta = account.metadata || {};
    payload.email = account.email || "";
    payload.displayName = account.displayName || "";
    payload.photoURL = account.photoURL || "";
    payload.createdAt = meta.creationTime || new Date().toISOString();
  }
  await ref.set(payload, { merge: true });
  return { uid: id, isAdmin: !!isAdmin, createdProfile: !snap.exists };
}

// Test hooks: swap the Firestore read and reset the cache without a network.
function _setFetcherForTests(fn) {
  fetcher = fn;
  cache = { at: 0, map: null };
}
function _setAuthForTests(api) {
  authOverride = api || null;
}
function _setDbForTests(fake) {
  dbOverride = fake || null;
}
function _resetForTests() {
  fetcher = readToolsFromFirestore;
  cache = { at: 0, map: null };
  db = null;
  triedInit = false;
  initError = "";
  dbOverride = null;
  authOverride = null;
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
  listAuthAccounts,
  deleteUser,
  setUserAdmin,
  sendError,
  httpError,
  _setFetcherForTests,
  _setAuthForTests,
  _setDbForTests,
  _resetForTests,
};
