import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const gemini = require('../../plugins/ai/gemini.js');
const axios = require('axios');

function stream(answer: string) {
  return JSON.stringify([['wrb.fr', null, JSON.stringify([null, null, null, null, [['rc_1', [answer]]]])]]);
}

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

  it('works without either API key and safely encodes the supplied question', async () => {
    vi.stubEnv('GEMINI_API_KEY', '');
    const prompt = 'مرحبا "Gemini" & + \n test';
    const post = vi.spyOn(axios, 'post').mockResolvedValue({ data: stream('أهلاً بك') });
    const res = response();
    await gemini.handler({ query: { question: prompt } }, res);
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({ success: true, model_used: 'gemini-web', reply: 'أهلاً بك' });
    const [url, body, config] = post.mock.calls[0];
    expect(new URL(url as string).hostname).toBe('gemini.google.com');
    const outer = JSON.parse(new URLSearchParams(body as string).get('f.req')!);
    expect(JSON.parse(outer[1])[0][0]).toBe(prompt);
    expect(JSON.stringify(config)).not.toMatch(/api.key|authorization/i);
  });

  it('keeps short answers and the final cumulative frame without duplicating text', () => {
    expect(gemini.parseGeminiResponse(stream('Hi') + '\n' + stream('Hi there'))).toBe('Hi there');
    expect(gemini.parseGeminiResponse('invalid\n' + stream('نعم'))).toBe('نعم');
  });

  it('accepts the q and text aliases used by other AI plugins', async () => {
    vi.stubEnv('GEMINI_API_KEY', 'test-key');
    vi.spyOn(axios, 'post').mockResolvedValue({ data: stream('hello') });
    for (const query of [{ q: 'hello' }, { text: 'hello' }, { prompt: 'hello' }]) {
      const res = response();
      await gemini.handler({ query }, res);
      expect(res.status).toHaveBeenCalledWith(200);
    }
  });

  it('does not report an empty or blocked response as success', async () => {
    vi.stubEnv('GEMINI_API_KEY', 'test-key');
    vi.spyOn(axios, 'post').mockResolvedValue({ data: '<html>Sign in</html>' });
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