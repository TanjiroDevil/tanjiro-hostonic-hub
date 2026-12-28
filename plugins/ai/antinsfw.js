const axios = require("axios");

// Anything the caller sends is fetched by this server, so the URL is checked
// first: no other protocol, no internal address, and no SVG (an SVG can carry
// script, and this endpoint is public).
const BLOCKED_HOST =
  /^(localhost|127\.|0\.0\.0\.0|\[?::1\]?|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|.*\.local$|.*\.internal$|metadata\..*)/i;

function assertImageUrl(raw) {
  const value = String(raw || "").trim();
  if (!value) throw new Error("imageUrl is required.");
  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error("imageUrl must be a full http(s) URL.");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("Only http and https URLs are allowed.");
  }
  if (BLOCKED_HOST.test(parsed.hostname)) {
    throw new Error("That host is not allowed.");
  }
  if (/\.svg$/i.test(parsed.pathname)) {
    throw new Error("SVG is not accepted. Send a jpg, png, gif or webp image.");
  }
  return parsed.toString();
}

// SVG and XML are text formats that can run code when opened, so they are
// refused by the response type and again by the first bytes of the body.
function looksLikeMarkup(buffer) {
  const start = Buffer.from(buffer.slice(0, 400)).toString("utf8").replace(/^\uFEFF/, "").trimStart().toLowerCase();
  return start.startsWith("<svg") || start.startsWith("<?xml") || start.startsWith("<!doctype") || start.startsWith("<html");
}

module.exports = {
  name: 'antinsfw',
  category: 'ai',
  path: '/api/ai/antinsfw',
  description: "Anti-NSFW image classifier (Nyckel).",
  method: "GET",
  parameters: [
    { name: "imageUrl", required: true, description: "URL of the image to check." },
  ],
  assertImageUrl,
  handler: async (req, res) => {
    const imageUrl = (req.query && req.query.imageUrl) || (req.body && req.body.imageUrl);
    if (!imageUrl)
      return res.status(200).json({
        api: "NSFW Detector",
        status: "online",
        usage: "/api/ai/antinsfw?imageUrl=LINK",
      });
    let safeUrl;
    try {
      safeUrl = assertImageUrl(imageUrl);
    } catch (e) {
      return res.status(400).json({ status: "error", message: e.message });
    }
    try {
      const imgRes = await axios.get(safeUrl, {
        responseType: "arraybuffer",
        timeout: 15000,
        maxContentLength: 5 * 1024 * 1024,
        headers: { "User-Agent": "Mozilla/5.0", Accept: "image/*" },
      });
      const ct = String(imgRes.headers["content-type"] || "").toLowerCase();
      if (!ct || !ct.startsWith("image/")) throw new Error("URL is not an image");
      if (ct.includes("svg") || ct.includes("xml")) {
        throw new Error("SVG is not accepted. Send a jpg, png, gif or webp image.");
      }
      if (looksLikeMarkup(imgRes.data)) {
        throw new Error("That file is SVG or markup, whatever its type says. Send a jpg, png, gif or webp image.");
      }
      const b64 = Buffer.from(imgRes.data).toString("base64");
      const nyck = await axios.post(
        "https://www.nyckel.com/v1/functions/o2f0jzcdyut2qxhu/invoke",
        { data: `data:${ct};base64,${b64}` },
        { headers: { "Content-Type": "application/json" }, timeout: 15000 }
      );
      const label = String(nyck.data.labelName || "").toLowerCase();
      return res.status(200).json({
        status: "success",
        prediction:
          label === "porn" ? "محتوى غير لائق ⚠️" : label === "safe" ? "محتوى آمن ✅" : label,
        accuracy: (nyck.data.confidence * 100).toFixed(2) + "%",
        format: ct.split("/")[1],
      });
    } catch (e) {
      return res.status(400).json({ status: "error", message: e.message });
    }
  },
};
