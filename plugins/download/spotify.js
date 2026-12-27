// Spotify → SaveTube MP3 downloader (CommonJS for unified dispatcher)
const axios = require("axios");
const crypto = require("crypto");
const { pipeline } = require("stream/promises");
const { nezukoResolve } = require("./ytdl.js");

class SaveTubeEngine {
  constructor() {
    this.ky = "C5D58EF67A7584E4A29F6C35BBC4EB12";
    this.m =
      /^((?:https?:)?\/\/)?((?:www|m|music)\.)?(?:youtube\.com|youtu\.be)\/(?:watch\?v=)?(?:embed\/)?(?:v\/)?(?:shorts\/)?([a-zA-Z0-9_-]{11})/;
    this.is = axios.create({
      headers: {
        "content-type": "application/json",
        origin: "https://yt.savetube.me",
        "user-agent": "Mozilla/5.0 (Android 15; Mobile)",
      },
      timeout: 900000,
    });
  }

  async decrypt(enc) {
    const buf = Buffer.from(enc, "base64");
    const key = Buffer.from(this.ky, "hex");
    const iv = buf.slice(0, 16);
    const data = buf.slice(16);
    const decipher = crypto.createDecipheriv("aes-128-cbc", key, iv);
    const decrypted = Buffer.concat([decipher.update(data), decipher.final()]);
    return JSON.parse(decrypted.toString());
  }

  async getCdn() {
    const res = await this.is.get("https://media.savetube.vip/api/random-cdn");
    return { status: true, data: res.data.cdn };
  }

  async getDownloadUrl(youtubeUrl) {
    const id = youtubeUrl.match(this.m)?.[3];
    if (!id) throw new Error("رابط يوتيوب غير صالح");
    const cdn = await this.getCdn();
    const info = await this.is.post(`https://${cdn.data}/v2/info`, {
      url: `https://www.youtube.com/watch?v=${id}`,
    });
    if (info.data?.status === false || typeof info.data?.data !== "string") {
      throw new Error(info.data?.message || "SaveTube returned no audio information.");
    }
    const dec = await this.decrypt(info.data.data);
    const dl = await this.is.post(`https://${cdn.data}/download`, {
      id,
      downloadType: "audio",
      quality: "128",
      key: dec.key,
    });
    if (!dl.data?.data?.downloadUrl) throw new Error("SaveTube returned no MP3 URL.");
    return dl.data.data.downloadUrl;
  }
}

const UA_DL =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36";

function normalizeText(value) {
  return String(value || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/&amp;/g, "&")
    .replace(/[^\p{L}\p{N}\s]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function parseDurationSeconds(value) {
  const text = String(value || "").toLowerCase();
  const colon = text.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
  if (colon) {
    const a = Number(colon[1]);
    const b = Number(colon[2]);
    const c = colon[3] ? Number(colon[3]) : 0;
    return colon[3] ? a * 3600 + b * 60 + c : a * 60 + b;
  }
  let total = 0;
  const hours = text.match(/(\d+)\s*hour/);
  const minutes = text.match(/(\d+)\s*minute/);
  const seconds = text.match(/(\d+)\s*second/);
  if (hours) total += Number(hours[1]) * 3600;
  if (minutes) total += Number(minutes[1]) * 60;
  if (seconds) total += Number(seconds[1]);
  return total || 0;
}

function readTextNode(node) {
  if (!node) return "";
  if (typeof node.simpleText === "string") return node.simpleText;
  if (Array.isArray(node.runs)) return node.runs.map((r) => r.text || "").join("");
  return "";
}

function extractJsonObject(source, openBraceIndex) {
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = openBraceIndex; i < source.length; i++) {
    const ch = source[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === "{") depth++;
    else if (ch === "}") {
      depth--;
      if (depth === 0) return source.slice(openBraceIndex, i + 1);
    }
  }
  return "";
}

function extractYouTubeCandidates(html) {
  const candidates = [];
  const seen = new Set();
  const marker = '"videoRenderer":';
  let cursor = 0;

  while (candidates.length < 25) {
    const markerIndex = html.indexOf(marker, cursor);
    if (markerIndex === -1) break;
    const openBrace = html.indexOf("{", markerIndex + marker.length);
    if (openBrace === -1) break;
    cursor = openBrace + 1;

    const raw = extractJsonObject(html, openBrace);
    if (!raw) continue;

    try {
      const item = JSON.parse(raw);
      const id = item.videoId;
      if (!id || seen.has(id)) continue;
      seen.add(id);

      const title = readTextNode(item.title);
      const channel =
        readTextNode(item.ownerText) ||
        readTextNode(item.longBylineText) ||
        readTextNode(item.shortBylineText);
      const durationLabel =
        readTextNode(item.lengthText) ||
        item.lengthText?.accessibility?.accessibilityData?.label ||
        "";

      if (!title) continue;
      candidates.push({
        id,
        title,
        channel,
        durationSeconds: parseDurationSeconds(durationLabel),
      });
    } catch {}
  }

  return candidates;
}

function scoreYouTubeCandidate(candidate, title, artist, durationMs) {
  const targetTitle = normalizeText(title);
  const targetArtist = normalizeText(artist);
  const haystack = normalizeText(`${candidate.title} ${candidate.channel}`);
  const titleOnly = normalizeText(candidate.title);
  let score = 0;

  if (targetTitle && titleOnly.includes(targetTitle)) score += 45;
  if (targetArtist && haystack.includes(targetArtist)) score += 30;

  for (const token of targetTitle.split(" ").filter((t) => t.length > 2)) {
    if (titleOnly.includes(token)) score += 7;
  }
  for (const token of targetArtist.split(" ").filter((t) => t.length > 2)) {
    if (haystack.includes(token)) score += 8;
  }

  if (/official audio|audio official/.test(haystack)) score += 28;
  else if (/\baudio\b/.test(haystack)) score += 16;
  if (/official visuali[sz]er|visuali[sz]er/.test(haystack)) score += 10;
  if (/lyrics?|lyric video/.test(haystack)) score += 6;
  if (targetArtist && haystack.includes(`${targetArtist} topic`)) score += 24;
  if (/vevo|official/.test(haystack)) score += 8;

  const targetDuration = Math.round((Number(durationMs) || 0) / 1000);
  if (targetDuration > 0 && candidate.durationSeconds > 0) {
    const diff = Math.abs(candidate.durationSeconds - targetDuration);
    if (diff <= 3) score += 35;
    else if (diff <= 8) score += 24;
    else if (diff <= 20) score += 12;
    else if (diff > 60) score -= 30;
  }

  const unwanted = [
    "cover",
    "karaoke",
    "instrumental",
    "reaction",
    "sped up",
    "nightcore",
    "slowed",
    "remix",
    "live",
    "1 hour",
    "loop",
  ];
  for (const word of unwanted) {
    if (haystack.includes(word) && !targetTitle.includes(word)) score -= 18;
  }
  if (candidate.durationSeconds > 900) score -= 35;

  return score;
}

async function searchYouTubeCandidates(searchQuery) {
  try {
    const yt = await axios.get(
      `https://www.youtube.com/results?search_query=${encodeURIComponent(searchQuery)}`,
      {
        headers: {
          "User-Agent": UA_DL,
          "Accept-Language": "en-US,en;q=0.9",
        },
        timeout: 15000,
      }
    );
    const candidates = extractYouTubeCandidates(yt.data);
    if (candidates.length) return candidates;
  } catch {}
  return [];
}

async function findYouTubeId(title, artist, durationMs) {
  const queries = [
    `${artist} ${title} official audio`,
    `${artist} ${title} audio`,
    `${title} ${artist}`,
  ]
    .map((q) => q.replace(/\s+/g, " ").trim())
    .filter(Boolean);

  for (const searchQuery of queries) {
    const candidates = await searchYouTubeCandidates(searchQuery);
    if (!candidates.length) continue;
    candidates.sort(
      (a, b) =>
        scoreYouTubeCandidate(b, title, artist, durationMs) -
        scoreYouTubeCandidate(a, title, artist, durationMs)
    );
    if (candidates[0]?.id) return candidates[0].id;
  }

  // Fallback: Yahoo SERP.
  try {
    const query = `${artist} ${title} audio site:youtube.com/watch`.trim();
    const y = await axios.get(
      `https://search.yahoo.com/search?p=${encodeURIComponent(
        query
      )}&n=10`,
      {
        headers: { "User-Agent": UA_DL, "Accept-Language": "en-US,en;q=0.9" },
        timeout: 15000,
      }
    );
    const m = y.data.match(
      /(?:watch%3[fF]v%3[dD]|watch\?v=)([a-zA-Z0-9_-]{11})/
    );
    if (m) return m[1];
  } catch {}
  return "";
}

function safeFilename(value) {
  return String(value || "spotify-track")
    .replace(/[\\/:*?"<>|]+/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120) || "spotify-track";
}

async function convertWithRetry(youtubeVideoUrl, attempts = 3) {
  // جرب كل خدمة أكثر من مرة، لأن المحولات الخارجية متذبذبة
  const services = [
    () => nezukoResolve(youtubeVideoUrl, "mp3").then((r) => r.download),
    () => new SaveTubeEngine().getDownloadUrl(youtubeVideoUrl),
  ];
  for (let round = 0; round < attempts; round++) {
    for (const svc of services) {
      try {
        const url = await svc();
        if (url) return url;
      } catch {}
    }
  }
  return null;
}

async function streamMp3(downloadUrl, res, filename) {
  const upstream = await axios.get(downloadUrl, {
    responseType: "stream",
    headers: {
      "User-Agent": UA_DL,
      Accept: "audio/mpeg,audio/*,*/*",
      Referer: "https://www.youtube.com/",
    },
    timeout: 900000,
    maxRedirects: 5,
  });

  const type = String(upstream.headers["content-type"] || "").toLowerCase();
  if (!type.startsWith("audio/") && !type.includes("application/octet-stream")) {
    upstream.data.destroy();
    throw new Error("خدمة التحويل لم تُرجع ملف صوت صالحاً. حاول مجدداً لاحقاً.");
  }

  if (!res.headersSent) {
    const safe = safeFilename(filename);
    res.statusCode = 200;
    res.setHeader("Content-Type", "audio/mpeg");
    if (upstream.headers["content-length"]) {
      res.setHeader("Content-Length", upstream.headers["content-length"]);
    }
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="${safe.replace(/[^\x20-\x7e]/g, "_")}.mp3"; filename*=UTF-8''${encodeURIComponent(safe)}.mp3`
    );
    res.setHeader("Cache-Control", "no-store");
  }
  return pipeline(upstream.data, res);
}

async function metadataFromSpotify(trackId) {
  try {
    const r = await axios.get(
      `https://open.spotify.com/embed/track/${trackId}`,
      {
        headers: { "User-Agent": UA_DL, "Accept-Language": "en-US,en;q=0.9" },
        timeout: 15000,
      }
    );
    const html = r.data;
    const nameMatch = html.match(/"name":"([^"]+)","uri":"spotify:track:/);
    const artistsMatch = html.match(/"artists":\[([^\]]+)\]/);
    const coverMatch = html.match(
      /"url":"(https:\/\/(?:i\.scdn\.co|image-cdn[^"/]*\.spotifycdn\.com)\/image\/[^"]+)"/
    );
    if (!nameMatch) return null;
    const artistNames = [];
    if (artistsMatch) {
      const re = /"name":"([^"]+)"/g;
      let mm;
      while ((mm = re.exec(artistsMatch[1])) !== null) artistNames.push(mm[1]);
    }
    return {
      title: nameMatch[1],
      artist: artistNames.join(", "),
      cover: coverMatch ? coverMatch[1] : "",
    };
  } catch {
    return null;
  }
}

async function metadataFromApple(url) {
  try {
    const r = await axios.get(url, {
      headers: { "User-Agent": UA_DL, "Accept-Language": "en-US,en;q=0.9" },
      timeout: 15000,
    });
    const html = r.data;
    const ld = html.match(/<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/);
    if (ld) {
      try {
        const data = JSON.parse(ld[1]);
        const audio = data.audio || data;
        const name = audio.name || data.name;
        const artist = (audio.byArtist && audio.byArtist.name) || (data.byArtist && data.byArtist.name) || "";
        if (name) return { title: name, artist, cover: "" };
      } catch {}
    }
    const t = html.match(/<meta property="og:title" content="([^"]+)"/);
    if (t) return { title: t[1].replace(/\s*-\s*Song by.*$/i, ""), artist: "", cover: "" };
    return null;
  } catch {
    return null;
  }
}

module.exports = {
  name: 'spotify',
  category: 'download',
  path: '/api/download/spotify',
  description:
    "Download a song as MP3 through the YouTube engine, with SaveTube as a fallback. Accepts title+artist (preferred) or a Spotify track URL or ID.",
  method: "GET",
  parameters: [
    { name: "title", required: false, description: "Song title." },
    { name: "artist", required: false, description: "Artist name." },
    { name: "url", required: false, description: "Spotify track URL or ID." },
    { name: "duration_ms", required: false, description: "Track duration in milliseconds, for exact matching." },
    { name: "format", required: false, description: "Set to blob to return the MP3 file directly." },
  ],
  handler: async (req, res) => {
    let queryParams = req.query || {};
    if (req.url && Object.keys(queryParams).length === 0) {
      try {
        const urlObj = new URL(
          req.url,
          `http://${req.headers?.host || "localhost"}`
        );
        queryParams = Object.fromEntries(urlObj.searchParams.entries());
      } catch (e) {}
    }
    let body = req.body || {};
    if (typeof body === "string") {
      try {
        body = JSON.parse(body);
      } catch (e) {}
    }

    const title = (queryParams.title || body.title || "").toString().trim();
    const artist = (queryParams.artist || body.artist || "").toString().trim();
    const durationMs = Number(
      queryParams.duration_ms || queryParams.duration || body.duration_ms || body.duration || 0
    );
    const wantsBlob = ["blob", "audio", "mp3", "download"].includes(
      (queryParams.format || queryParams.response || body.format || "")
        .toString()
        .toLowerCase()
    );
    const trackUrl = (
      queryParams.url ||
      body.url ||
      queryParams.id ||
      body.id ||
      ""
    )
      .toString()
      .trim();

    if (!title && !trackUrl) {
      return res.status(200).json({
        title: "Spotify SaveTube MP3 Downloader API",
        status: "Online ✅",
        usage: "?title=NAME&artist=OPTIONAL   أو   ?url=SPOTIFY_OR_APPLE_MUSIC_URL",
        dev: "Tanjiro ✨",
      });
    }

    try {
      let finalTitle = title;
      let finalArtist = artist;
      let cover = "";

      if (!finalTitle && trackUrl) {
        let meta = null;
        if (/music\.apple\.com\//.test(trackUrl)) {
          meta = await metadataFromApple(trackUrl);
          if (!meta) {
            return res.status(400).json({
              status: "error",
              message: "فشل استخراج بيانات الأغنية من Apple Music.",
            });
          }
        } else {
          const idMatch = trackUrl.match(/track[/:]([a-zA-Z0-9]{22})/);
          const trackId = idMatch
            ? idMatch[1]
            : /^[a-zA-Z0-9]{22}$/.test(trackUrl)
            ? trackUrl
            : "";
          if (!trackId) {
            return res.status(400).json({
              status: "error",
              message: "أدخل title أو رابط أغنية Spotify / Apple Music صالح.",
            });
          }
          meta = await metadataFromSpotify(trackId);
          if (!meta) {
            return res.status(400).json({
              status: "error",
              message: "فشل استخراج بيانات الأغنية من Spotify.",
            });
          }
        }
        finalTitle = meta.title;
        finalArtist = meta.artist || finalArtist;
        cover = meta.cover;
      }

      const videoId = await findYouTubeId(finalTitle, finalArtist, durationMs);
      if (!videoId) {
        return res
          .status(404)
          .json({ status: "error", message: "الأغنية غير متاحة حالياً." });
      }

      const youtubeVideoUrl = `https://www.youtube.com/watch?v=${videoId}`;

      // أرسل هيدرز التحميل قبل بدء التحويل، فيظهر الملف في تنزيلات المتصفح فوراً
      if (wantsBlob) {
        const safe = safeFilename(`${finalTitle}${finalArtist ? " - " + finalArtist : ""}`);
        res.statusCode = 200;
        res.setHeader("Content-Type", "audio/mpeg");
        res.setHeader("Cache-Control", "no-store");
        res.setHeader(
          "Content-Disposition",
          `attachment; filename="${safe.replace(/[^\x20-\x7e]/g, "_")}.mp3"; filename*=UTF-8''${encodeURIComponent(safe)}.mp3`
        );
        if (typeof res.flushHeaders === "function") res.flushHeaders();
      }

      const finalMp3Url = await convertWithRetry(youtubeVideoUrl, 3);
      if (!finalMp3Url) {
        if (wantsBlob) return res.end(); // الهيدرز انرسلت، التحميل يفشل بهدوء في المتصفح
        return res.status(502).json({ status: "error", message: "خدمات تحويل الصوت غير متاحة لهذه الأغنية حالياً. حاول مجدداً لاحقاً." });
      }

      if (wantsBlob) {
        return await streamMp3(
          finalMp3Url,
          res,
          `${finalTitle}${finalArtist ? " - " + finalArtist : ""}`
        );
      }

      return res.status(200).json({
        status: "success",
        title: finalTitle,
        artist: finalArtist,
        image: cover,
        youtube_source: youtubeVideoUrl,
        download_url: finalMp3Url,
        dev: "Tanjiro ✨",
      });
    } catch (error) {
      if (res.headersSent || res.destroyed) {
        if (!res.destroyed) res.destroy(error);
        return;
      }
      return res
        .status(500)
        .json({ status: "error", message: error.message || String(error) });
    }
  },
};
