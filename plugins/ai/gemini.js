const axios = require('axios');

class GeminiAPI {
    constructor({ apiKey, model } = {}) {
        this.apiKey = apiKey || process.env.GEMINI_API_KEY || '';
        this.model = model || process.env.GEMINI_MODEL || 'gemini-2.5-flash';
    }

    async chat(prompt) {
        if (!this.apiKey) {
            throw new Error('Missing GEMINI_API_KEY');
        }

        const payload = {
            contents: [
                {
                    parts: [{ text: prompt }],
                },
            ],
        };

        const { data } = await axios.post(
            `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(this.model)}:generateContent`,
            payload,
            {
                headers: { 'Content-Type': 'application/json', 'x-goog-api-key': this.apiKey },
                timeout: 25000,
            }
        );
        const text = (data?.candidates?.[0]?.content?.parts || [])
            .filter((part) => typeof part.text === 'string' && !part.thought)
            .map((part) => part.text)
            .join('')
            .trim();
        if (!text) {
            const error = new Error('لم يُرجع Gemini إجابة نصية؛ جرّب صياغة أخرى للسؤال.');
            error.code = 'EMPTY_RESPONSE';
            throw error;
        }
        return text;
    }
}

async function handler(req, res) {
    if (req.method && req.method !== 'GET') {
        res.setHeader('Allow', 'GET');
        return res.status(405).json({ success: false, error: 'هذه الواجهة تدعم GET فقط.' });
    }

    const prompt = req.query?.prompt ?? req.query?.q ?? req.query?.text;
    if (typeof prompt !== 'string' || !prompt.trim()) {
        return res.status(400).json({
            success: false,
            error: 'يرجى كتابة السؤال في معامل prompt',
        });
    }

    const gemini = new GeminiAPI();
    if (!gemini.apiKey) {
        return res.status(503).json({
            success: false,
            error: 'يجب ضبط GEMINI_API_KEY في إعدادات بيئة الخادم لتشغيل Gemini.',
        });
    }

    try {
        const reply = await gemini.chat(prompt.trim());
        return res.status(200).json({ success: true, model_used: gemini.model, reply });
    } catch (error) {
        const upstreamStatus = error.response?.status;
        const timedOut = error.code === 'ECONNABORTED' || error.code === 'ETIMEDOUT';
        const status = timedOut ? 504 : upstreamStatus === 429 ? 429 : 502;
        const message = timedOut
            ? 'انتهت مهلة انتظار Gemini؛ يرجى إعادة المحاولة.'
            : upstreamStatus === 429
                ? 'تم تجاوز حد طلبات Gemini؛ يرجى المحاولة لاحقاً.'
                : upstreamStatus === 401 || upstreamStatus === 403
                    ? 'تعذّر التحقق من مفتاح Gemini؛ راجع إعدادات الخادم وصلاحيات المفتاح.'
                    : error.code === 'EMPTY_RESPONSE'
                        ? error.message
                        : 'تعذّر الحصول على رد من Gemini؛ يرجى إعادة المحاولة.';
        return res.status(status).json({ success: false, error: message });
    }
}

// Callable export for direct serverless usage, with metadata for the dispatcher.
module.exports = handler;
module.exports.handler = handler;
module.exports.description = 'إجابات ذكية وسريعة باستخدام نموذج Gemini من Google';
module.exports.method = 'GET';
module.exports.parameters = [{ name: 'prompt', required: true, description: 'السؤال أو النص المطلوب.' }];
