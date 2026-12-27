const axios = require('axios');

// Parse Google's newline-framed responses. Frames contain cumulative answers,
// so select the last answer rather than concatenate duplicate snapshots.
function parseGeminiResponse(responseText) {
    let answer = '';
    for (const line of String(responseText).split('\n')) {
        if (!line.trim() || !isNaN(line.trim())) continue;
        try {
            const frames = JSON.parse(line);
            if (!Array.isArray(frames)) continue;
            for (const frame of frames) {
                if (!Array.isArray(frame) || frame[0] !== 'wrb.fr' || typeof frame[2] !== 'string') continue;
                try {
                    const inner = JSON.parse(frame[2]);
                    if (!Array.isArray(inner?.[4])) continue;
                    for (const item of inner[4]) {
                        if (Array.isArray(item) && typeof item[0] === 'string' && item[0].startsWith('rc_') &&
                            Array.isArray(item[1]) && typeof item[1][0] === 'string' && item[1][0].trim()) {
                            answer = item[1][0].trim();
                            break;
                        }
                    }
                } catch { /* Ignore malformed frames, not valid subsequent ones. */ }
            }
        } catch { /* Skip the anti-XSSI prefix and framing metadata. */ }
    }
    if (!answer) {
        const error = new Error('لم يُرجع سكراب Gemini إجابة نصية؛ قد يتطلب الموقع جلسة أو يكون قد تغيّر.');
        error.code = 'EMPTY_RESPONSE';
        throw error;
    }
    return answer;
}

async function gemini(prompt) {
    const url = new URL('https://gemini.google.com/_/BardChatUi/data/assistant.lamda.BardFrontendService/StreamGenerate');
    url.search = new URLSearchParams({
        bl: 'boq_assistant-bard-web-server_20251112.03_p0',
        'f.sid': String(Math.floor(Math.random() * 1e18)),
        hl: 'id', _reqid: String(Math.floor(Math.random() * 1e7)), rt: 'c',
    }).toString();
    // JSON serialization safely handles quotes, newlines, Arabic and ampersands.
    const payload = [[prompt, 0, null, null, null, null, 0], ['id'], null, null];
    const body = new URLSearchParams({ 'f.req': JSON.stringify([null, JSON.stringify(payload)]) }).toString();
    const { data } = await axios.post(url.toString(), body, {
        headers: {
            accept: '*/*',
            'accept-language': 'id-ID,id;q=0.9,en-US;q=0.8,en;q=0.7',
            'content-type': 'application/x-www-form-urlencoded;charset=UTF-8',
            origin: 'https://gemini.google.com', referer: 'https://gemini.google.com/',
            'user-agent': 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/139.0.0.0 Mobile Safari/537.36',
            'x-same-domain': '1',
        },
        responseType: 'text', timeout: 25000,
        // Do not follow redirects into sign-in or another host.
        maxRedirects: 0,
    });
    return parseGeminiResponse(data);
}

async function handler(req, res) {
    if (req.method && req.method !== 'GET') {
        res.setHeader('Allow', 'GET');
        return res.status(405).json({ success: false, error: 'هذه الواجهة تدعم GET فقط.' });
    }

    const prompt = req.query?.prompt ?? req.query?.question ?? req.query?.q ?? req.query?.text;
    if (typeof prompt !== 'string' || !prompt.trim()) {
        return res.status(400).json({
            success: false,
            error: 'يرجى كتابة السؤال في معامل prompt',
        });
    }

    try {
        const reply = await gemini(prompt.trim());
        return res.status(200).json({ success: true, model_used: 'gemini-web', reply });
    } catch (error) {
        const upstreamStatus = error.response?.status;
        const timedOut = error.code === 'ECONNABORTED' || error.code === 'ETIMEDOUT';
        const status = timedOut ? 504 : upstreamStatus === 429 ? 429 : 502;
        const message = timedOut
            ? 'انتهت مهلة انتظار Gemini؛ يرجى إعادة المحاولة.'
            : upstreamStatus === 429
                ? 'تم تجاوز حد طلبات Gemini؛ يرجى المحاولة لاحقاً.'
                : upstreamStatus === 401 || upstreamStatus === 403
                    ? 'رفض موقع Gemini طلب السكراب؛ قد يتطلب جلسة تسجيل دخول.'
                    : error.code === 'EMPTY_RESPONSE'
                        ? error.message
                        : 'تعذّر الحصول على رد من Gemini؛ يرجى إعادة المحاولة.';
        return res.status(status).json({ success: false, error: message });
    }
}

// Callable export for direct serverless usage, with metadata for the dispatcher.
module.exports = handler;
module.exports.handler = handler;
Object.defineProperty(module.exports, 'name', { value: 'gemini', configurable: true });
module.exports.category = 'ai';
module.exports.path = '/api/ai/gemini';
module.exports.description = "Fast, smart answers using Google's Gemini model.";
module.exports.method = 'GET';
module.exports.parameters = [{ name: 'prompt', required: true, description: "The question or text to send." }];

module.exports.parseGeminiResponse = parseGeminiResponse;
