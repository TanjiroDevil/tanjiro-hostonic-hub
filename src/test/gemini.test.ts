import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const gemini = require('../../plugins/ai/gemini.js');
const axios = require('axios');

function response() {
  return { status: vi.fn().mockReturnThis(), json: vi.fn().mockReturnThis(), setHeader: vi.fn() };
}

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });

describe('Gemini plugin compatibility', () => {
  it('exports a callable handler with dispatcher parameter metadata', () => {
    expect(typeof gemini).toBe('function');
    expect(gemini.handler).toBe(gemini);
    expect(gemini.method).toBe('GET');
    expect(gemini.parameters).toEqual([{ name: 'prompt', required: true, description: 'السؤال أو النص المطلوب.' }]);
  });

  it('rejects missing, blank, and non-string prompts without calling Google', async () => {
    const post = vi.spyOn(axios, 'post');
    for (const query of [undefined, {}, { prompt: ' ' }, { prompt: ['hello'] }]) {
      const res = response();
      await gemini.handler({ method: 'GET', query }, res);
      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({ success: false, error: 'يرجى كتابة السؤال في معامل prompt' });
    }
    expect(post).not.toHaveBeenCalled();
  });

  it('reports missing server configuration without calling Google', async () => {
    vi.stubEnv('GEMINI_API_KEY', '');
    const post = vi.spyOn(axios, 'post');
    const res = response();
    await gemini.handler({ query: { prompt: 'مرحبا' } }, res);
    expect(res.status).toHaveBeenCalledWith(503);
    expect(post).not.toHaveBeenCalled();
  });

  it('returns the same success/model_used/reply structure as the other AI plugins', async () => {
    vi.stubEnv('GEMINI_API_KEY', 'test-key');
    vi.stubEnv('GEMINI_MODEL', 'gemini-2.5-flash');
    const post = vi.spyOn(axios, 'post').mockResolvedValue({ data: { candidates: [{ content: { parts: [
      { text: 'private reasoning', thought: true }, { text: ' أهلاً' }, { text: ' بك ' },
    ] } }] } });
    const res = response();
    await gemini.handler({ query: { prompt: ' مرحبا ' } }, res);
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({ success: true, model_used: 'gemini-2.5-flash', reply: 'أهلاً بك' });
    expect(post).toHaveBeenCalledWith(expect.not.stringContaining('test-key'),
      { contents: [{ parts: [{ text: 'مرحبا' }] }] },
      { headers: { 'Content-Type': 'application/json', 'x-goog-api-key': 'test-key' }, timeout: 25000 });
  });

  it('accepts the q and text aliases used by other AI plugins', async () => {
    vi.stubEnv('GEMINI_API_KEY', 'test-key');
    vi.spyOn(axios, 'post').mockResolvedValue({ data: { candidates: [{ content: { parts: [{ text: 'hello' }] } }] } });
    for (const query of [{ q: 'hello' }, { text: 'hello' }]) {
      const res = response();
      await gemini.handler({ query }, res);
      expect(res.status).toHaveBeenCalledWith(200);
    }
  });

  it('does not report an empty or blocked response as success', async () => {
    vi.stubEnv('GEMINI_API_KEY', 'test-key');
    vi.spyOn(axios, 'post').mockResolvedValue({ data: {} });
    const res = response();
    await gemini.handler({ query: { prompt: 'hello' } }, res);
    expect(res.status).toHaveBeenCalledWith(502);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ success: false }));
  });

  it.each([
    [{ code: 'ECONNABORTED' }, 504],
    [{ response: { status: 429 } }, 429],
    [{ response: { status: 403 }, message: 'private upstream key' }, 502],
  ])('maps upstream failures without exposing credentials', async (error, status) => {
    vi.stubEnv('GEMINI_API_KEY', 'test-key');
    vi.spyOn(axios, 'post').mockRejectedValue(error);
    const res = response();
    await gemini.handler({ query: { prompt: 'hello' } }, res);
    expect(res.status).toHaveBeenCalledWith(status);
    expect(res.json).toHaveBeenCalledWith({ success: false, error: expect.any(String) });
    expect(JSON.stringify(res.json.mock.calls)).not.toContain('private upstream key');
  });

  it('rejects unsupported methods explicitly', async () => {
    const res = response();
    await gemini.handler({ method: 'POST', query: { prompt: 'hello' } }, res);
    expect(res.status).toHaveBeenCalledWith(405);
    expect(res.setHeader).toHaveBeenCalledWith('Allow', 'GET');
  });
});