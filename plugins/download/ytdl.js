// تحميل MP3 من يوتيوب عبر cobalt (بنية بلجن الموقع الموحدة)
// ملف: plugins/download/ytmp3.js
const axios = require("axios");

const UA =
  "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36";

function extractVideoId(url) {
  const rx = /^.*(?:(?:youtu\.be\/|v\/|vi\/|u\/\w\/|embed\/|shorts\/)|(?:(?:watch)?\?v(?:i)?=|\&v(?:i)?=))([^#\&\?]*).*/;
  const m = String(url || "").match(rx);
  return m && m[1] ? m[1] : "";
}

async function getVideoInfo(url, id) {
  // نجيب كوكيز طازة من صفحة التحميل أول، بدل الكوكيز القديمة المكتوبة في الكود الأصلي
  const page = await axios.get(`https://v4.mp3youtube.cc/download/${id}`, {
    headers: { "User-Agent": UA },
    timeout: 30000,
  });
  const setCookies = page.headers["set-cookie"] || [];
  const cookies = setCookies.map((c) => c.split(";")[0].trim()).join("; ");

  const res = await axios.post(
    "https://v4.mp3youtube.cc/api/getVideoInfo",
    new URLSearchParams({ link: url }).toString(),
    {
      headers: {
        Accept: "*/*",
        "Accept-Language": "id-ID,id;q=0.9,en-US;q=0.8,en;q=0.7",
        "Content-Type": "application/x-www-form-urlencoded",
        Cookie: cookies,
        Origin: "https://v4.mp3youtube.cc",
        Referer: `https://v4.mp3youtube.cc/download/${id}`,
        "User-Agent": UA,
        "X-Requested-With": "XMLHttpRequest",
      },
      timeout: 30000,
    }
  );
  const d = res.data || {};
  return {
    title: d.title || "YouTube Audio",
    channel: d.channelTitle || "",
    thumbnail: d.thumbnail || "",
    durasi: d.videoTime || "",
  };
}

async function convertToMp3(url) {
  const payload = {
    aFormat: "opus",
    isAudioOnly: true,
    url: url,
    vQuality: "360",
  };
  const json = await axios.post("https://api.cobalt.tools/api/json", payload, {
    headers: {
      Accept: "application/json",
      "Accept-Language": "id-ID,id;q=0.9,en-US;q=0.8,en;q=0.7",
      "Content-Type": "application/json",
      Origin: "https://cobalt.tools",
      Referer: "https://cobalt.tools/",
      "User-Agent": UA,
    },
    timeout: 120000,
  });
  const audioUrl = json.data && json.data.url;
  if (!audioUrl) throw new Error("cobalt لم يرجع رابط صوت.");
  return audioUrl;
}

module.exports = {
  name: "ytmp3",
  category: "download",
  path: "/api/download/ytmp3",
  description: "تحميل الصوت MP3 من رابط يوتيوب عبر cobalt.",
  method: "GET",
  parameters: [
    { name: "url", required: true, description: "رابط فيديو يوتيوب." },
  ],
  handler: async (req, res) => {
    const url = ((req.query && req.query.url) || "").toString().trim();
    if (!url) {
      return res.status(200).json({
        status: "Online",
        usage: "?url=YOUTUBE_LINK",
      });
    }

    const id = extractVideoId(url);
    if (!id) {
      return res.status(400).json({ status: false, error: "رابط يوتيوب غير صالح." });
    }

    try {
      const info = await getVideoInfo(url, id);
      const mp3 = await convertToMp3(url);
      return res.status(200).json({
        status: true,
        result: {
          title: info.title,
          channel: info.channel,
          thumbnail: info.thumbnail,
          duration: info.durasi,
          mp3,
        },
      });
    } catch (e) {
      const status = e.response?.status;
      return res.status(502).json({
        status: false,
        error: `فشل التحويل${status ? ` (HTTP ${status} من الخدمة)` : ""}: ${e.message}`,
      });
    }
  },
};
