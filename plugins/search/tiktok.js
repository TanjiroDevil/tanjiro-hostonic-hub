const axios = require("axios");
const FormData = require("form-data");

const BASE_URL = "https://tikwm.com";

function normalizeUrl(url) {
  if (!url) return null;
  if (/^https?:\/\//i.test(url)) return url;
  return BASE_URL + (url.startsWith("/") ? url : `/${url}`);
}

async function searchTikWM(query, count = 15, cursor = 0) {
  const cleanQuery = String(query || "").trim();
  if (!cleanQuery) {
    throw new Error("Query is required");
  }

  const form = new FormData();
  form.append("keywords", cleanQuery);
  form.append("count", String(count));
  form.append("cursor", String(cursor));
  form.append("web", "1");
  form.append("hd", "1");

  const { data } = await axios.post(`${BASE_URL}/api/feed/search`, form, {
    headers: {
      ...form.getHeaders(),
      Accept: "application/json, text/plain, */*",
      "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
    },
    timeout: 20000,
  });

  const videos = data?.data?.videos;
  if (!Array.isArray(videos) || videos.length === 0) {
    return [];
  }

  return videos.map((video) => ({
    id: video.video_id || video.aweme_id || null,
    title: video.title || "",
    region: video.region || null,
    duration: video.duration || 0,
    play: normalizeUrl(video.play),
    hdplay: normalizeUrl(video.hdplay || video.play),
    wmplay: normalizeUrl(video.wmplay),
    music: normalizeUrl(video.music),
    cover: normalizeUrl(video.cover),
    author: {
      id: video.author?.id || null,
      username: video.author?.unique_id || null,
      nickname: video.author?.nickname || null,
      avatar: normalizeUrl(video.author?.avatar),
    },
    stats: {
      plays: video.play_count ?? 0,
      likes: video.digg_count ?? 0,
      comments: video.comment_count ?? 0,
      shares: video.share_count ?? 0,
    },
  }));
}

async function handler(req, res) {
  const query = req.query?.q || req.query?.text || req.body?.q;
  const count = Math.min(Math.max(Number(req.query?.count) || 15, 1), 30);
  const cursor = Math.max(Number(req.query?.cursor) || 0, 0);

  if (!query || !String(query).trim()) {
    return res.status(400).json({
      status: false,
      error: "Query is required (?q=...)",
    });
  }

  try {
    const results = await searchTikWM(query, count, cursor);
    return res.status(200).json({
      status: true,
      query: String(query).trim(),
      count: results.length,
      result: results,
    });
  } catch (error) {
    const statusCode = error.response?.status || 500;
    return res.status(statusCode).json({
      status: false,
      error: error.response?.data?.msg || error.message || "TikWM search failed",
    });
  }
}

handler.meta = {
  name: "TikTok Search",
  category: "Search",
  path: "/search/tiktok",
};

module.exports = handler;
module.exports.searchTikWM = searchTikWM;
