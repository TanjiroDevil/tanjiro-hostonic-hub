import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import { Readable, Writable } from 'node:stream';
import { fetchSpotifyAudio, saveSpotifyAudio } from '../lib/spotify-download';

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('Spotify file delivery', () => {
  it('returns audio and requests blob output', async () => {
    const blob = new Blob(['ID3audio'], { type: 'audio/mpeg' });
    const fetcher = vi.fn().mockResolvedValue({ ok: true, headers: new Headers({ 'content-type': 'audio/mpeg' }), blob: async () => blob });
    vi.stubGlobal('fetch', fetcher);
    expect(await fetchSpotifyAudio(new URLSearchParams({ title: 'Venom', format: 'blob' }))).toBe(blob);
    expect(fetcher.mock.calls[0][0]).toContain('format=blob');
  });
  it('shows the real API error instead of saving JSON as MP3', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 502, headers: new Headers({ 'content-type': 'application/json' }), json: async () => ({ message: 'Converter unavailable' }) }));
    await expect(fetchSpotifyAudio(new URLSearchParams())).rejects.toThrow('Converter unavailable');
  });
  it('rejects success JSON rather than downloading it as audio', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, headers: new Headers({ 'content-type': 'application/json' }), json: async () => ({ status: 'success' }) }));
    await expect(fetchSpotifyAudio(new URLSearchParams())).rejects.toThrow('Download failed');
  });
  it('rejects HTML responses', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, headers: new Headers({ 'content-type': 'text/html' }) }));
    await expect(fetchSpotifyAudio(new URLSearchParams())).rejects.toThrow('did not return an audio file');
  });
  it('rejects empty audio', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, headers: new Headers({ 'content-type': 'audio/mpeg' }), blob: async () => new Blob([]) }));
    await expect(fetchSpotifyAudio(new URLSearchParams())).rejects.toThrow('empty');
  });
  it('keeps the download URL alive long enough and sanitizes the filename', () => {
    const create = vi.fn(() => 'blob:audio');
    const revoke = vi.fn();
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: create, revokeObjectURL: revoke }));
    const clicked: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function () { clicked.push(this.download); });
    const timer = vi.spyOn(globalThis, 'setTimeout').mockImplementation(() => 0 as any);
    saveSpotifyAudio(new Blob(['audio']), 'Song / Artist');
    expect(clicked).toEqual(['Song  Artist.mp3']);
    expect(timer).toHaveBeenCalledWith(expect.any(Function), 30000);
    expect(revoke).not.toHaveBeenCalled();
  });
});

function plugin(converter: any) {
  const realRequire = createRequire(import.meta.url);
  const video = { videoRenderer: { videoId: 'qtLXOKC1SHE', title: { simpleText: 'Eminem Venom Official Audio' }, ownerText: { simpleText: 'Eminem' }, lengthText: { simpleText: '4:29' } } };
  const module = { exports: {} as any };
  const axios = {
    get: vi.fn(async () => ({ data: JSON.stringify(video) })),
    create: () => ({
      get: async () => ({ data: { cdn: 'cdn.savetube.vip' } }),
      post: async () => ({ data: { status: false, data: null, message: 'upstream unavailable' } }),
    }),
  };
  runInNewContext(readFileSync('plugins/download/spotify.js', 'utf8'), {
    module, Buffer, URL, URLSearchParams,
    require: (id: string) => id === 'axios' ? axios : id === './ytdl.js' ? { youtubeV2: converter } : realRequire(id),
  });
  return { handler: module.exports.handler, axios };
}

function response() {
  return { statusCode: 200, body: null as any, status(code: number) { this.statusCode = code; return this; }, json(body: any) { this.body = body; return this; } };
}

describe('Spotify conversion', () => {
  it('uses the working ytdl converter with the matched YouTube video', async () => {
    const converter = vi.fn().mockResolvedValue({ download: 'https://cdn.example/audio.mp3' });
    const res = response();
    await plugin(converter).handler({ query: { title: 'Venom', artist: 'Eminem' } }, res);
    expect(converter).toHaveBeenCalledWith('https://www.youtube.com/watch?v=qtLXOKC1SHE', 'mp3');
    expect(res.body.download_url).toBe('https://cdn.example/audio.mp3');
    expect(res.statusCode).toBe(200);
  });
  it('returns a clear 502 if both converters fail, including null SaveTube data', async () => {
    const res = response();
    await plugin(vi.fn().mockRejectedValue(new Error('notube unavailable'))).handler({ query: { title: 'Venom', artist: 'Eminem', format: 'blob' } }, res);
    expect(res.statusCode).toBe(502);
    expect(res.body.message).toContain('خدمات تحويل الصوت غير متاحة');
    expect(res.body.message).not.toContain('Buffer');
  });
  it('catches asynchronous stream failures before sending headers', async () => {
    const { handler, axios } = plugin(vi.fn().mockResolvedValue({ download: 'https://cdn.example/audio.mp3' }));
    axios.get.mockResolvedValueOnce({ data: JSON.stringify({ videoRenderer: { videoId: 'qtLXOKC1SHE', title: { simpleText: 'Venom' } } }) }).mockRejectedValueOnce(new Error('Audio fetch failed'));
    const res = response();
    await handler({ query: { title: 'Venom', format: 'blob' } }, res);
    expect(res.statusCode).toBe(500);
    expect(res.body.message).toBe('Audio fetch failed');
  });
  it('streams audio with a safe Arabic attachment filename and waits for delivery', async () => {
    const { handler, axios } = plugin(vi.fn().mockResolvedValue({ download: 'https://cdn.example/audio.mp3' }));
    const audio = Buffer.from('ID3audio');
    axios.get.mockResolvedValueOnce({ data: JSON.stringify({ videoRenderer: { videoId: 'qtLXOKC1SHE', title: { simpleText: 'أغنية' } } }) }).mockResolvedValueOnce({ data: Readable.from([audio]), headers: { 'content-type': 'audio/mpeg', 'content-length': String(audio.length) } } as any);
    const chunks: Buffer[] = [];
    const headers: Record<string, string> = {};
    const res = Object.assign(new Writable({ write(chunk, encoding, cb) { chunks.push(chunk); cb(); } }), { statusCode: 200, setHeader(key: string, value: string) { headers[key] = value; } });
    await handler({ query: { title: 'أغنية', format: 'blob' } }, res);
    expect(Buffer.concat(chunks)).toEqual(audio);
    expect(res.writableFinished).toBe(true);
    expect(headers['Content-Type']).toBe('audio/mpeg');
    expect(headers['Content-Disposition']).toContain("filename*=UTF-8''");
    expect(headers['Content-Disposition']).toMatch(/^[\x20-\x7e]+$/);
  });
  it('rejects an upstream HTML page before claiming it is an MP3', async () => {
    const { handler, axios } = plugin(vi.fn().mockResolvedValue({ download: 'https://cdn.example/audio.mp3' }));
    const stream = Readable.from(['<html>Error</html>']);
    axios.get.mockResolvedValueOnce({ data: JSON.stringify({ videoRenderer: { videoId: 'qtLXOKC1SHE', title: { simpleText: 'Venom' } } }) }).mockResolvedValueOnce({ data: stream, headers: { 'content-type': 'text/html' } } as any);
    const res = response();
    await handler({ query: { title: 'Venom', format: 'blob' } }, res);
    expect(res.statusCode).toBe(500);
    expect(res.body.message).toContain('ملف صوت صالحاً');
    expect(stream.destroyed).toBe(true);
  });
});