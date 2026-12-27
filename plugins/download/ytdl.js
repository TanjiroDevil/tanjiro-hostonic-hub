// تحميل من يوتيوب (MP3/MP4) عبر خدمة all-download-media-v2
// ملف: plugins/download/ytdl.js

const NEZUKO_API = "https://api.nezuko-wa.web.id/api/download/all-download-media-v2";
const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

async function nezukoResolve(videoUrl, format) {
  // أول طلب: يجيب الجودات المتاحة
  const list = await fetch(`${NEZUKO_API}?url=${encodeURIComponent(videoUrl)}`, {
    signal: AbortSignal.timeout(60000),
    headers: { Accept: "application/json", "User-Agent": UA },
  });
  if (!list.ok) throw new Error(`الخدمة ردت HTTP ${list.status}`);
  const data = await list.json();
  if (!data || data.success !== true) throw new Error(data?.message || "فشل تحليل الرابط.");

  let qualityId = "";
  if (format === "mp3") {
    const audios = Array.isArray(data.audios) ? data.audios : [];
    if (!audios.length || !audios[0]?.id) throw new Error("لا توجد صيغة صوتية لهذا الرابط.");
    qualityId = String(audios[0].id);
  } else {
    const videos = Array.isArray(data.videos) ? data.videos : [];
    if (!videos.length || !videos[0]?.id) throw new Error("لا توجد صيغة فيديو لهذا الرابط.");
    qualityId = String(videos[0].id);
  }

  // ثاني طلب: يجيب رابط التحميل المباشر
  const dl = await fetch(
    `${NEZUKO_API}?url=${encodeURIComponent(videoUrl)}&quality=${encodeURIComponent(qualityId)}`,
    {
      signal: AbortSignal.timeout(180000),
      headers: { Accept: "application/json", "User-Agent": UA },
    }
  );
  if (!dl.ok) throw new Error(`الخدمة ردت HTTP ${dl.status} عند جلب رابط التحميل.`);
  const out = await dl.json();
  if (!out || out.success !== true || !out.download_url)
    throw new Error("تعذر الحصول على رابط التحميل المباشر.");

  return {
    title: data.info?.title || "YouTube Media",
    format,
    download: out.download_url,
  };
}

module.exports = {
  name: 'ytdl',
  category: 'download',
  path: '/api/download/ytdl',
  description: "YouTube downloader (mp3/mp4) powered by all-download-media-v2.",
  method: "GET",
  parameters: [
    { name: "mp3url", required: false, description: "YouTube video URL to convert to MP3." },
    { name: "mp4url", required: false, description: "YouTube video URL to convert to MP4." },
  ],
  handler: async (req, res) => {
    const q = req.query || {};
    const { mp3url, mp4url } = q;
    let videoUrl = "";
    let format = "";
    if (mp3url) { videoUrl = mp3url; format = "mp3"; }
    else if (mp4url) { videoUrl = mp4url; format = "mp4"; }
    if (!videoUrl)
      return res.status(200).json({
        status: "Online",
        usage: { audio: "?mp3url=LINK", video: "?mp4url=LINK" },
      });
    try {
      const result = await nezukoResolve(videoUrl, format);
      return res.status(200).json({
        status: true,
        result: { type: format === "mp4" ? "Video (MP4)" : "Audio (MP3)", ...result },
      });
    } catch (e) {
      return res.status(500).json({ status: false, error: e.message });
    }
  },
  nezukoResolve,
};
