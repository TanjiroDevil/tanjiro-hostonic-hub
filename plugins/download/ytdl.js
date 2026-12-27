// تحميل MP3 من يوتيوب عبر ytmp3.gg (نفس الهيدرز والكوكيز الأصلية بدون أي تعديل)
// ملف: plugins/download/ytmp3.js
const axios = require('axios');

async function ytmp3(bitrate, mode, url) {
  const headers = {
    'accept': 'application/json',
    'accept-language': 'id-ID,id;q=0.9,en-US;q=0.8,en;q=0.7',
    'content-type': 'application/json',
    'origin': 'https://ytmp3.gg',
    'priority': 'u=1, i',
    'referer': 'https://ytmp3.gg/',
    'sec-ch-ua': '"Google Chrome";v="143", "Chromium";v="143", "Not A(Brand";v="24"',
    'sec-ch-ua-mobile': '?1',
    'sec-ch-ua-platform': '"Android"',
    'sec-fetch-dest': 'empty',
    'sec-fetch-mode': 'cors',
    'sec-fetch-site': 'cross-site',
    'user-agent': 'Mozilla/5.0 (Linux; Android 6.0; Nexus 5 Build/MRA58N) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36'
  };

  const { data: v } = await axios.post('https://hub.y2mp3.co/', {
    audioBitrate: bitrate,
    audioFormat: "mp3",
    brandName: "ytmp3.gg",
    downloadMode: mode,
    url: url
  }, {
    headers
  });

  return {
    title: v?.filename,
    url: v?.url,
    progressUrl: v?.progressUrl || null,
    size: v?.size || null,
    raw: v
  };
}

module.exports = {
  name: 'ytmp3',
  category: 'download',
  path: '/api/download/ytmp3',
  description: 'تحميل الصوت MP3 من رابط يوتيوب عبر ytmp3.gg.',
  method: 'GET',
  parameters: [
    { name: 'url', required: true, description: 'رابط فيديو يوتيوب.' },
    { name: 'bitrate', required: false, description: 'جودة الصوت، الافتراضي 128.' }
  ],
  handler: async (req, res) => {
    const q = req.query || {};
    const url = (q.url || '').toString().trim();
    const bitrate = (q.bitrate || '128').toString().trim();

    if (!url) {
      return res.status(200).json({
        status: 'Online',
        usage: '?url=YOUTUBE_LINK&bitrate=128'
      });
    }

    try {
      const data = await ytmp3(bitrate, 'audio', url);
      if (!data.url && !data.progressUrl) {
        // وضع التشخيص: نرجع رد الخدمة الخام عشان نعرف شكل ردها الفعلي
        return res.status(502).json({ status: false, error: 'الخدمة لم ترجع رابط تحميل.', raw: data.raw });
      }
      return res.status(200).json({
        status: true,
        result: {
          title: data.title,
          mp3: data.url,
          progressUrl: data.progressUrl,
          size: data.size
        }
      });
    } catch (e) {
      const status = e.response?.status;
      return res.status(502).json({
        status: false,
        error: `فشل التحويل${status ? ` (HTTP ${status} من الخدمة)` : ''}: ${e.message}`
      });
    }
  }
};
