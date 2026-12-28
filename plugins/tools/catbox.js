/*
 * File upload — send a file, get a public link back.
 *
 * Ported from the WhatsApp bot command "img2link". The bot read the media off
 * the message it was replying to; an API has no messages, so the caller sends
 * the file itself:
 *
 *   curl -X POST https://tanjiro-dev.my.id/api/tools/catbox -F "file=@photo.png"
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

const EXT_BY_TYPE = {
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/gif": ".gif",
  "image/webp": ".webp",
  "image/bmp": ".bmp",
  "video/mp4": ".mp4",
  "video/webm": ".webm",
  "video/quicktime": ".mov",
  "audio/mpeg": ".mp3",
  "audio/mp4": ".m4a",
  "audio/ogg": ".ogg",
  "audio/wav": ".wav",
  "application/pdf": ".pdf",
  "application/zip": ".zip",
  "application/json": ".json",
  "text/plain": ".txt",
};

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
  name: "catbox",
  category: "tools",
  path: "/api/tools/catbox",
  description:
    "Upload an image or file and get a public link back from envs.sh (max 4 MB). Links last 30 days to a year.",
  method: "POST",
  parameters: [
    {
      name: "file",
      required: true,
      description: "The file to upload, sent as multipart/form-data. Up to 4 MB.",
    },
    {
      name: "filename",
      required: false,
      description: "Optional name to store it under. Defaults to the uploaded file's own name.",
    },
  ],
  handler: async (req, res) => {
    const query = (req && req.query) || {};
    const contentTypeHeader = String(
      (req && req.headers && req.headers["content-type"]) || ""
    );
    const declaredLength = Number((req && req.headers && req.headers["content-length"]) || 0);

    const usage = {
      name: "File Uploader",
      status: "Online",
      usage: "POST /api/tools/catbox with multipart/form-data, field name: file",
      example:
        'curl -X POST https://tanjiro-dev.my.id/api/tools/catbox -F "file=@photo.png"',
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

    const type = fileType && fileType !== "application/octet-stream" ? fileType : "application/octet-stream";
    let finalName = safeFileName(
      fileName || String(query.filename || ""),
      "file" + (EXT_BY_TYPE[type] || "")
    );
    if (!/\.[A-Za-z0-9]{1,5}$/.test(finalName)) {
      const guess = EXT_BY_TYPE[type];
      if (guess) finalName += guess;
    }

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
