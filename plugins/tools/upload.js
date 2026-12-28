/*
 * File upload — send a file, get a public link back.
 *
 * Ported from the WhatsApp bot command "img2link". The bot read the media off
 * the message it was replying to; an API has no messages, so the caller sends
 * the file itself:
 *
 *   curl -X POST https://tanjiro-dev.my.id/api/tools/upload -F "file=@photo.png"
 *
 * The bytes go straight to envs.sh, which keeps them at a public link. No
 * account, no API key, and no server-side fetching of any other URL.
 *
 * Why envs.sh and not catbox.moe: Catbox answers 412 "Invalid uploader" to
 * anonymous uploads from datacenter networks such as the host this runs on.
 *
 * Size: the hosting platform caps a function request body at 4.5 MB, so the
 * file itself is capped at 4 MB and anything bigger is refused here with a
 * clear 413 instead of failing inside the platform.
 */
const https = require("https");

const UPLOAD_ENDPOINT = "https://envs.sh/";
const MAX_FILE_BYTES = 4 * 1024 * 1024; // 4 MB, leaves room for the form envelope
const MAX_BODY_BYTES = 4.5 * 1024 * 1024; // the platform's own request-body ceiling
const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36";

// Only these types may ever be published. Everything else is refused before a
// byte leaves this server: no HTML pages, no SVG (an SVG can carry script and
// becomes a hosted attack page), no JS, no XML, no archives.
const ALLOWED_TYPES = {
  "image/jpeg": { ext: ".jpg", magic: [Buffer.from([0xff, 0xd8, 0xff])] },
  "image/png": { ext: ".png", magic: [Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])] },
  "image/gif": { ext: ".gif", magic: [Buffer.from("GIF87a", "latin1"), Buffer.from("GIF89a", "latin1")] },
  "image/webp": { ext: ".webp", magic: [Buffer.from("RIFF", "latin1")], riff: "WEBP" },
  "image/bmp": { ext: ".bmp", magic: [Buffer.from([0x42, 0x4d])] },
  "image/avif": { ext: ".avif", magic: [], ftyp: "avif" },
  "video/mp4": { ext: ".mp4", magic: [], ftyp: "isom" },
  "video/webm": { ext: ".webm", magic: [Buffer.from([0x1a, 0x45, 0xdf, 0xa3])] },
  "video/quicktime": { ext: ".mov", magic: [], ftyp: "qt  " },
  "audio/mpeg": { ext: ".mp3", magic: [Buffer.from("ID3", "latin1"), Buffer.from([0xff, 0xfb]), Buffer.from([0xff, 0xf3]), Buffer.from([0xff, 0xf2])] },
  "audio/mp4": { ext: ".m4a", magic: [], ftyp: "M4A " },
  "audio/ogg": { ext: ".ogg", magic: [Buffer.from("OggS", "latin1")] },
  "audio/wav": { ext: ".wav", magic: [Buffer.from("RIFF", "latin1")], riff: "WAVE" },
  "application/pdf": { ext: ".pdf", magic: [Buffer.from("%PDF", "latin1")] },
};

// Text-based formats that are refused by name as well as by content, so the
// caller gets a clear reason instead of a generic type error.
const BLOCKED_TYPES = /^(image\/svg\+xml|text\/html|application\/xhtml\+xml|text\/javascript|application\/javascript|application\/ecmascript|application\/xml|text\/xml|application\/x-shockwave-flash|application\/x-httpd-php)$/i;

const ALLOWED_LIST = Object.keys(ALLOWED_TYPES).join(", ");

// What the bytes actually are, decided from the file's own header. A caller can
// write any content type it likes; this is the part it cannot fake.
function sniffType(buffer) {
  if (!buffer || buffer.length < 4) return null;
  const head = buffer.slice(0, 16).toString("latin1");
  for (const [type, rule] of Object.entries(ALLOWED_TYPES)) {
    for (const magic of rule.magic) {
      if (buffer.length >= magic.length && buffer.slice(0, magic.length).equals(magic)) {
        if (rule.riff) {
          if (buffer.length >= 12 && buffer.slice(8, 12).toString("latin1") === rule.riff) return type;
          continue;
        }
        return type;
      }
    }
  }
  // ISO base media files (mp4, mov, m4a, avif) name themselves at offset 4.
  if (buffer.length >= 12 && buffer.slice(4, 8).toString("latin1") === "ftyp") {
    const brand = buffer.slice(8, 12).toString("latin1");
    if (brand === "avif" || brand === "avis") return "image/avif";
    if (brand === "qt  ") return "video/quicktime";
    if (brand.startsWith("M4A")) return "audio/mp4";
    if (/^(isom|iso2|mp41|mp42|avc1|dash)$/.test(brand)) return "video/mp4";
  }
  void head;
  return null;
}

// SVG, HTML and XML are text, so they are caught by their opening tag as well
// as by content type: a file called photo.png that starts with <svg is refused.
function looksLikeMarkup(buffer) {
  const start = buffer.slice(0, 400).toString("utf8").replace(/^\uFEFF/, "").trimStart().toLowerCase();
  return (
    start.startsWith("<svg") ||
    start.startsWith("<?xml") ||
    start.startsWith("<!doctype") ||
    start.startsWith("<html") ||
    start.startsWith("<script") ||
    start.startsWith("<%")
  );
}

/*
 * The single gate every upload passes through. Returns either
 *   { ok: true, type, fileName }
 * or
 *   { ok: false, status, message }
 * Kept separate from the handler so it can be tested without a network call.
 */
function validateUpload(input) {
  const buffer = (input && input.buffer) || Buffer.alloc(0);
  const declared = String((input && input.declaredType) || "").split(";")[0].trim().toLowerCase();
  const rawName = String((input && input.fileName) || "");

  if (!buffer.length) return { ok: false, status: 400, message: "The file is empty." };
  if (buffer.length > MAX_FILE_BYTES) {
    return {
      ok: false,
      status: 413,
      message: `The file is over the 4 MB limit (${(buffer.length / 1024 / 1024).toFixed(2)} MB).`,
    };
  }
  if (BLOCKED_TYPES.test(declared) || /\.svg$/i.test(rawName)) {
    return {
      ok: false,
      status: 415,
      message:
        "SVG, HTML, JS and XML files are not accepted: they can run code when someone opens the link. Send an image (jpg, png, gif, webp, bmp, avif), a video, audio or a PDF.",
    };
  }
  if (looksLikeMarkup(buffer)) {
    return {
      ok: false,
      status: 415,
      message:
        "That file is text markup (SVG, HTML or XML), whatever its name says. It can run code when opened, so it is refused. Send an image, a video, audio or a PDF.",
    };
  }

  const sniffed = sniffType(buffer);
  if (!sniffed) {
    return {
      ok: false,
      status: 415,
      message: `This file type is not accepted. Allowed: ${ALLOWED_LIST}.`,
    };
  }
  if (declared && declared !== "application/octet-stream" && declared !== sniffed) {
    return {
      ok: false,
      status: 415,
      message: `The file says it is ${declared} but its content is ${sniffed}. Rename it or send the right file.`,
    };
  }

  const rule = ALLOWED_TYPES[sniffed];
  const cleaned = safeFileName(rawName, "");
  const base = cleaned.replace(/\.[A-Za-z0-9]{1,5}$/, "") || "file";
  return { ok: true, type: sniffed, fileName: `${base}${rule.ext}` };
}

function safeFileName(raw, fallback) {
  const base = String(raw || "")
    .split(/[\\/]/)
    .pop();
  const cleaned = base
    .replace(/[^\w.\-]+/g, "_")
    .replace(/^[._]+/, "")
    .slice(0, 120);
  return cleaned || fallback;
}

// The request is buffered whole, so a hand-written parser is enough: find the
// boundary, then walk part by part. Works the same on Vercel and on a plain
// Node server, with no multipart dependency.
function parseMultipart(buffer, contentType) {
  const match = /boundary=(?:"([^"]+)"|([^;]+))/i.exec(contentType);
  const boundary = (match && (match[1] || match[2]) || "").trim();
  if (!boundary) return null;

  const delimiter = Buffer.from(`--${boundary}`);
  const parts = [];
  let cursor = buffer.indexOf(delimiter);
  if (cursor === -1) return null;

  while (cursor !== -1) {
    cursor += delimiter.length;
    const after = buffer.slice(cursor, cursor + 2).toString("latin1");
    if (after === "--") break; // closing delimiter
    if (after === "\r\n") cursor += 2;

    const headerEnd = buffer.indexOf("\r\n\r\n", cursor);
    if (headerEnd === -1) break;

    const headers = buffer.slice(cursor, headerEnd).toString("utf8");
    const bodyStart = headerEnd + 4;
    const next = buffer.indexOf(delimiter, bodyStart);
    if (next === -1) break;

    const bodyEnd = buffer.slice(next - 2, next).toString("latin1") === "\r\n" ? next - 2 : next;
    const disposition = /content-disposition:([^\r\n]*)/i.exec(headers);
    const nameMatch = disposition && /name="([^"]*)"/i.exec(disposition[1]);
    const fileNameMatch = disposition && /filename="([^"]*)"/i.exec(disposition[1]);
    const typeMatch = /content-type:\s*([^\r\n]+)/i.exec(headers);

    parts.push({
      name: nameMatch ? nameMatch[1] : "",
      fileName: fileNameMatch ? fileNameMatch[1] : "",
      type: typeMatch ? typeMatch[1].trim().toLowerCase() : "",
      data: buffer.slice(bodyStart, bodyEnd),
    });

    cursor = next;
  }

  return parts;
}

function buildMultipart(fileName, contentType, fileBuffer) {
  const boundary =
    "----HostonicUpload" + Date.now().toString(16) + Math.random().toString(16).slice(2, 10);
  const chunks = [
    Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${fileName}"\r\n` +
        `Content-Type: ${contentType}\r\n\r\n`,
      "utf8"
    ),
    fileBuffer,
    Buffer.from(`\r\n--${boundary}--\r\n`, "utf8"),
  ];
  return { boundary, body: Buffer.concat(chunks) };
}

// A plain https request, not a library: the bytes, the boundary and
// Content-Length are exactly what we build, so the host sees the same request
// on any platform.
function postToHost(payload, boundary) {
  return new Promise((resolve, reject) => {
    const request = https.request(
      UPLOAD_ENDPOINT,
      {
        method: "POST",
        headers: {
          "Content-Type": `multipart/form-data; boundary=${boundary}`,
          "Content-Length": String(payload.length),
          "User-Agent": UA,
          Accept: "*/*",
          Connection: "close",
        },
        timeout: 60000,
      },
      (response) => {
        const chunks = [];
        response.on("data", (chunk) => chunks.push(chunk));
        response.on("end", () =>
          resolve({
            status: response.statusCode,
            body: Buffer.concat(chunks).toString("utf8").trim(),
          })
        );
      }
    );
    request.on("timeout", () => request.destroy(new Error("The upload host did not answer in time.")));
    request.on("error", reject);
    request.end(payload);
  });
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let settled = false;
    const finish = (err, value) => {
      if (settled) return;
      settled = true;
      if (err) reject(err);
      else resolve(value);
    };

    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > limit) {
        const err = new Error("The request body is larger than 4.5 MB.");
        err.tooLarge = true;
        finish(err);
        if (typeof req.destroy === "function") req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => finish(null, Buffer.concat(chunks)));
    req.on("error", (err) => finish(err));
  });
}

module.exports = {
  name: "upload",
  category: "tools",
  path: "/api/tools/upload",
  description:
    "Upload an image, video, audio file or PDF and get a public link back from envs.sh (max 4 MB). SVG, HTML, JS and XML are refused. Links last 30 days to a year.",
  method: "POST",
  parameters: [
    {
      name: "file",
      required: true,
      description: "The file to upload, sent as multipart/form-data. Up to 4 MB.",
    },
  ],
  validateUpload,
  sniffType,
  handler: async (req, res) => {
    const query = (req && req.query) || {};
    const contentTypeHeader = String(
      (req && req.headers && req.headers["content-type"]) || ""
    );
    const declaredLength = Number((req && req.headers && req.headers["content-length"]) || 0);

    const usage = {
      name: "File Uploader",
      status: "Online",
      usage: "POST /api/tools/upload with multipart/form-data, field name: file",
      example:
        'curl -X POST https://tanjiro-dev.my.id/api/tools/upload -F "file=@photo.png"',
      limits: "Up to 4 MB per file. The link is public and lasts 30 days to a year, by file size.",
    };

    if (declaredLength > MAX_BODY_BYTES) {
      return res.status(413).json({
        status: "error",
        message: "The request body is larger than 4.5 MB. Send a file of 4 MB or less.",
      });
    }

    let body;
    try {
      body = await readBody(req, MAX_BODY_BYTES);
    } catch (err) {
      if (err && err.tooLarge) {
        return res.status(413).json({
          status: "error",
          message: "The request body is larger than 4.5 MB. Send a file of 4 MB or less.",
        });
      }
      return res.status(400).json({
        status: "error",
        message: err && err.message ? err.message : "Could not read the request body.",
      });
    }

    if (!body || body.length === 0) {
      return res.status(200).json(usage);
    }

    let fileBuffer = null;
    let fileName = "";
    let fileType = "";

    if (/^multipart\/form-data/i.test(contentTypeHeader)) {
      const parts = parseMultipart(body, contentTypeHeader);
      if (!parts) {
        return res.status(400).json({
          status: "error",
          message: "Could not read the form data. Send it as multipart/form-data with a file field.",
        });
      }
      const filePart = parts.find((part) => part.fileName) || null;
      const fields = {};
      for (const part of parts) {
        if (!part.fileName && part.name) fields[part.name] = part.data.toString("utf8").trim();
      }
      if (!filePart) {
        return res.status(400).json({
          status: "error",
          message: "No file found in the form. Add a file field named \"file\".",
        });
      }
      fileBuffer = filePart.data;
      fileName = filePart.fileName;
      fileType = filePart.type;
      if (fields.filename) fileName = fields.filename;
    } else {
      // Raw body: the whole request is the file.
      fileBuffer = body;
      fileType = contentTypeHeader.split(";")[0].trim().toLowerCase();
      fileName = String(query.filename || (req.headers && req.headers["x-filename"]) || "");
    }

    if (!fileBuffer || fileBuffer.length === 0) {
      return res.status(400).json({ status: "error", message: "The file is empty." });
    }
    if (fileBuffer.length > MAX_FILE_BYTES) {
      return res.status(413).json({
        status: "error",
        message: `The file is ${(fileBuffer.length / 1024 / 1024).toFixed(2)} MB. The limit is 4 MB.`,
      });
    }

    // One gate for every path: allowlist by content, not by what the caller claims.
    const checked = validateUpload({
      buffer: fileBuffer,
      declaredType: fileType,
      fileName: fileName || String(query.filename || ""),
    });
    if (!checked.ok) {
      return res.status(checked.status).json({ status: "error", message: checked.message });
    }
    const type = checked.type;
    const finalName = checked.fileName;

    try {
      const { boundary, body: payload } = buildMultipart(finalName, type, fileBuffer);
      const upload = await postToHost(payload, boundary);
      const answer = upload.body;
      const url = /(https?:\/\/\S+)/i.exec(answer);
      if (!url) {
        throw new Error(
          answer
            ? `The upload host refused the file: ${answer.slice(0, 160)}`
            : `The upload host refused the file (HTTP ${upload.status}).`
        );
      }

      return res.status(200).json({
        status: "success",
        url: url[1],
        filename: finalName,
        size: fileBuffer.length,
        type,
        public: true,
        note: "Anyone with this link can open the file. It lasts 30 days to a year, depending on size.",
        via: "envs.sh",
      });
    } catch (err) {
      return res.status(400).json({
        status: "error",
        message: err && err.message ? err.message : String(err),
      });
    }
  },
};
