/*
 * Catbox uploader — file link in, Catbox link out.
 *
 * Ported from the WhatsApp bot command "img2link". An API has no chat messages,
 * so instead of pulling the media off a message it downloads the file from the
 * link you pass and uploads it to catbox.moe, which keeps it at a public URL.
 */
const axios = require("axios");

const CATBOX_ENDPOINT = "https://catbox.moe/user/api.php";
// Catbox itself accepts up to 200 MB. We stay well under that so one request
// cannot eat the function's memory or the request timeout.
const MAX_BYTES = 50 * 1024 * 1024;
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

function ipv4IsPrivate(ip) {
  const parts = ip.split(".").map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return false;
  }
  const [a, b] = parts;
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 192 && b === 0) ||
    a >= 224
  );
}

// The link is fetched by the server, so refuse anything pointing back inside
// the hosting network (localhost, cloud metadata, private ranges).
function isPrivateHost(hostname) {
  const host = String(hostname || "")
    .toLowerCase()
    .replace(/^\[|\]$/g, "");
  if (!host) return true;
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal")
  ) {
    return true;
  }
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) return ipv4IsPrivate(host);
  if (host.includes(":")) return true;
  return false;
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

function buildMultipart(fileName, contentType, fileBuffer) {
  const boundary =
    "----HostonicCatbox" + Date.now().toString(16) + Math.random().toString(16).slice(2, 10);
  const chunks = [
    Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="reqtype"\r\n\r\nfileupload\r\n`,
      "utf8"
    ),
    Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="fileToUpload"; filename="${fileName}"\r\n` +
        `Content-Type: ${contentType}\r\n\r\n`,
      "utf8"
    ),
    fileBuffer,
    Buffer.from(`\r\n--${boundary}--\r\n`, "utf8"),
  ];
  return { boundary, body: Buffer.concat(chunks) };
}

module.exports = {
  name: "catbox",
  category: "tools",
  path: "/api/tools/catbox",
  description:
    "Upload a file from a direct link to Catbox and get the hosted link back (max 50 MB).",
  method: "GET",
  parameters: [
    { name: "url", required: true, description: "Direct link of the file to upload." },
    {
      name: "filename",
      required: false,
      description: "Name to store the file under. Defaults to the name in the link.",
    },
  ],
  handler: async (req, res) => {
    const query = (req && req.query) || {};
    const body = (req && req.body) || {};
    const rawUrl = String(query.url || body.url || "").trim();
    const wantedName = String(query.filename || body.filename || "").trim();

    if (!rawUrl) {
      return res.status(200).json({
        name: "Catbox Uploader",
        status: "Online",
        usage: "/api/tools/catbox?url=FILE_LINK&filename=OPTIONAL",
        note: "Downloads the file at the link and returns a catbox.moe link. Max 50 MB.",
      });
    }

    let target;
    try {
      target = new URL(rawUrl);
    } catch {
      return res.status(400).json({ status: "error", message: "That is not a valid URL." });
    }
    if (target.protocol !== "http:" && target.protocol !== "https:") {
      return res
        .status(400)
        .json({ status: "error", message: "Only http and https links are supported." });
    }
    if (isPrivateHost(target.hostname)) {
      return res
        .status(400)
        .json({ status: "error", message: "Only public links are allowed." });
    }

    try {
      const download = await axios.get(target.href, {
        responseType: "arraybuffer",
        timeout: 30000,
        maxContentLength: MAX_BYTES,
        maxBodyLength: MAX_BYTES,
        maxRedirects: 5,
        headers: { "User-Agent": UA, Accept: "*/*" },
        validateStatus: (status) => status >= 200 && status < 300,
      });

      const data = Buffer.from(download.data);
      if (!data.length) throw new Error("The link returned an empty file.");
      if (data.length > MAX_BYTES) {
        throw new Error(`File is larger than ${MAX_BYTES / 1024 / 1024} MB.`);
      }

      const contentType = String(download.headers["content-type"] || "application/octet-stream")
        .split(";")[0]
        .trim()
        .toLowerCase();
      const fromLink = decodeURIComponent(target.pathname.split("/").pop() || "");
      const fallback = "file" + (EXT_BY_TYPE[contentType] || "");
      let fileName = safeFileName(wantedName || fromLink, fallback);
      if (!/\.[A-Za-z0-9]{1,5}$/.test(fileName)) fileName += EXT_BY_TYPE[contentType] || "";

      const { boundary, body: payload } = buildMultipart(fileName, contentType, data);
      const upload = await axios.post(CATBOX_ENDPOINT, payload, {
        headers: {
          "Content-Type": `multipart/form-data; boundary=${boundary}`,
          "Content-Length": String(payload.length),
          "User-Agent": UA,
          Accept: "*/*",
        },
        timeout: 60000,
        maxBodyLength: Infinity,
        maxContentLength: Infinity,
        responseType: "text",
        transformResponse: [(raw) => raw],
        validateStatus: () => true,
      });

      const answer = String(upload.data || "").trim();
      if (!/^https?:\/\/\S+$/i.test(answer)) {
        throw new Error(
          answer
            ? `Catbox refused the upload: ${answer.slice(0, 160)}`
            : `Catbox refused the upload (HTTP ${upload.status}).`
        );
      }

      return res.status(200).json({
        status: "success",
        url: answer,
        filename: fileName,
        size: data.length,
        type: contentType,
        source: target.href,
        via: "catbox.moe",
      });
    } catch (err) {
      return res.status(400).json({
        status: "error",
        message: err && err.message ? err.message : String(err),
      });
    }
  },
};
