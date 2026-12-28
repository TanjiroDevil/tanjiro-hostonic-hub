import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Server, ArrowRight, Loader2, Zap } from 'lucide-react';

const PROD_API = 'https://tanjiro-dev.my.id';

// The Vite dev server proxies /api to the real dispatcher, so the dev port can
// use a relative path. A static preview on any other port has no backend, so it
// talks to production instead.
function resolveApiBase(): string {
  if (typeof window === 'undefined') return '';
  const { hostname, port } = window.location;
  const isLocal = hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '0.0.0.0';
  return isLocal && port !== '8080' ? PROD_API : '';
}

const API_BASE = resolveApiBase();

const tools = ['AI chat', 'Lyrics', 'Media download', 'Public API'];

function LiveDemo() {
  const [prompt, setPrompt] = useState('Explain what an API is in one short sentence.');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [answer, setAnswer] = useState<string | null>(null);
  const [elapsed, setElapsed] = useState<number | null>(null);
  const [requestLine, setRequestLine] = useState<string | null>(null);

  const run = async (event?: React.FormEvent) => {
    event?.preventDefault();
    if (loading) return;

    const query = prompt.trim();
    if (!query) {
      setError('Write a prompt first.');
      return;
    }

    const path = `/api/ai/gemini?prompt=${encodeURIComponent(query)}`;
    setLoading(true);
    setError(null);
    setAnswer(null);
    setElapsed(null);
    setRequestLine(`GET ${path}`);
    const startedAt = Date.now();

    try {
      const response = await fetch(`${API_BASE}${path}`);
      const data = await response.json().catch(() => null);
      if (!response.ok || !data) {
        throw new Error(`The API answered with status ${response.status}.`);
      }
      const reply = data.reply ?? data.response ?? data.answer ?? data.message;
      if (!reply) throw new Error('The API answered without any text.');
      setAnswer(String(reply));
      setElapsed((Date.now() - startedAt) / 1000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The request failed. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="w-full max-w-xl mx-auto rounded-2xl border border-gray-700/60 bg-gray-900/70 backdrop-blur-md shadow-2xl shadow-blue-950/40 overflow-hidden">
      <div className="flex items-center gap-2 px-4 py-3 border-b border-gray-700/60 bg-gray-900/80">
        <span className="h-2.5 w-2.5 rounded-full bg-red-500/80" />
        <span className="h-2.5 w-2.5 rounded-full bg-yellow-500/80" />
        <span className="h-2.5 w-2.5 rounded-full bg-emerald-500/80" />
        <span className="ml-2 text-xs text-gray-400">Live AI</span>
        <span className="ml-auto text-[11px] text-emerald-400 flex items-center gap-1">
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" /> online
        </span>
      </div>

      <form onSubmit={run} className="p-4 sm:p-5 space-y-3">
        <input
          value={prompt}
          onChange={(event) => setPrompt(event.target.value)}
          aria-label="Ask the AI"
          className="w-full bg-gray-900/60 border border-gray-700 rounded-lg px-4 py-2.5 text-white text-sm placeholder-gray-500 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500/40 transition-colors"
          placeholder="Ask anything"
          maxLength={300}
        />
        <button
          type="submit"
          disabled={loading}
          className="w-full inline-flex items-center justify-center gap-2 bg-blue-600 text-white px-4 py-2.5 rounded-lg text-sm font-semibold hover:bg-blue-700 disabled:opacity-60 disabled:cursor-not-allowed transition-colors"
        >
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Zap className="h-4 w-4" />}
          {loading ? 'Thinking…' : 'Ask'}
        </button>
      </form>

      <div aria-live="polite" className="px-4 sm:px-5 pb-4 sm:pb-5">
        {error && (
          <p className="text-sm text-red-400 bg-red-500/10 border border-red-500/30 rounded-lg px-3 py-2">
            {error}
          </p>
        )}

        {answer && (
          <div className="rounded-lg border border-gray-700/60 bg-gray-950/60 px-3 py-2.5">
            <p className="text-sm text-gray-200 leading-relaxed whitespace-pre-wrap">{answer}</p>
            {elapsed !== null && (
              <p className="mt-2 text-[11px] text-gray-500">
                answered in {elapsed.toFixed(2)}s · {requestLine}
              </p>
            )}
          </div>
        )}

        {!error && !answer && (
          <p className="text-sm text-gray-500">
            {loading ? 'Waiting for the AI…' : 'Ask something and see the answer right here.'}
          </p>
        )}
      </div>
    </div>
  );
}

export function LandingPage() {
  return (
    <div className="relative flex min-h-screen flex-col bg-[#0a0e1a] text-white">
      {/* One continuous backdrop for the whole page, so the glow never seams
          between sections. */}
      <div className="pointer-events-none fixed inset-0 -z-10">
        <div
          className="absolute inset-0 opacity-60"
          style={{
            backgroundImage:
              'linear-gradient(to right, rgb(17 24 39 / 0.7) 1px, transparent 1px), linear-gradient(to bottom, rgb(17 24 39 / 0.7) 1px, transparent 1px)',
            backgroundSize: '44px 44px',
            maskImage: 'radial-gradient(ellipse 90% 70% at 50% 0%, black 45%, transparent 100%)',
          }}
        />
        <div
          className="absolute left-1/2 top-[-320px] h-[900px] w-[1100px] -translate-x-1/2 rounded-full"
          style={{ background: 'radial-gradient(circle, rgba(37,99,235,0.22) 0%, transparent 68%)' }}
        />
        <div
          className="absolute right-[-220px] bottom-[-260px] h-[700px] w-[700px] rounded-full"
          style={{ background: 'radial-gradient(circle, rgba(34,211,238,0.12) 0%, transparent 70%)' }}
        />
      </div>

      {/* Navigation */}
      <header className="fixed top-0 left-0 w-full z-50">
        <div className="bg-[#0a0e1a]/70 backdrop-blur-md border-b border-gray-800/50">
          <div className="container mx-auto px-4">
            <div className="flex items-center justify-between h-16">
              <Link to="/" className="flex items-center">
                <Server className="h-8 w-8 text-blue-500" />
                <span className="text-white text-xl font-bold ml-2">Hostonic</span>
              </Link>

              <div className="flex items-center gap-5">
                <a
                  href="https://tanjiro-dev.my.id/api/list"
                  target="_blank"
                  rel="noreferrer"
                  className="hidden sm:block text-sm text-gray-300 hover:text-blue-400 transition-colors"
                >
                  API
                </a>
                <Link to="/auth" className="text-sm text-gray-300 hover:text-blue-400 transition-colors">
                  Sign in
                </Link>
                <Link
                  to="/auth"
                  className="bg-blue-600 text-white px-4 py-2 rounded-lg text-sm font-semibold hover:bg-blue-700 transition-colors"
                >
                  Get started
                </Link>
              </div>
            </div>
          </div>
        </div>
      </header>

      {/* Hero */}
      <main className="relative flex flex-1 flex-col">
        <div className="container mx-auto my-auto px-4 pt-32 pb-16">
          <div className="max-w-3xl mx-auto text-center">
            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-blue-500/10 border border-blue-500/30 text-blue-300 text-xs mb-7">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
              Free to start · no account needed to try
            </div>

            <h1 className="text-4xl sm:text-5xl lg:text-6xl font-bold leading-[1.1] mb-5">
              One platform for{' '}
              <span className="bg-gradient-to-r from-blue-400 to-cyan-300 bg-clip-text text-transparent">
                AI, tools and media
              </span>
            </h1>

            <p className="text-lg text-gray-400 max-w-xl mx-auto mb-9">
              Useful tools in one place: ask the AI, grab media, and call it all from a public API.
            </p>

            <div className="flex flex-col sm:flex-row gap-3 justify-center mb-6">
              <Link
                to="/auth"
                className="cta-shimmer cta-glow inline-flex items-center justify-center gap-2 bg-blue-600 text-white px-7 py-3.5 rounded-lg font-semibold hover:bg-blue-500 transition-colors"
              >
                Get started free <ArrowRight className="h-4 w-4" />
              </Link>
              <a
                href="https://tanjiro-dev.my.id/api/list"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center justify-center gap-2 border border-gray-700 bg-gray-900/40 text-white px-7 py-3.5 rounded-lg font-semibold hover:bg-gray-800 transition-colors"
              >
                Browse the API
              </a>
            </div>

            <p className="text-sm text-gray-500">Free to start · open to everyone · no key required</p>
          </div>

          <div className="mt-14">
            <LiveDemo />
          </div>

          <div className="mt-10 flex flex-wrap items-center justify-center gap-2">
            {tools.map((tool) => (
              <span
                key={tool}
                className="text-xs text-gray-400 border border-gray-800 bg-gray-900/40 rounded-full px-3 py-1.5"
              >
                {tool}
              </span>
            ))}
          </div>
        </div>
      </main>

      {/* Footer */}
      <footer className="mt-auto border-t border-gray-800/60 py-8">
        <div className="container mx-auto px-4 flex flex-col sm:flex-row items-center justify-between gap-3">
          <div className="flex items-center">
            <Server className="h-5 w-5 text-blue-500" />
            <span className="text-white font-bold ml-2">Hostonic</span>
          </div>
          <p className="text-gray-500 text-xs">© 2027 Hostonic. All rights reserved.</p>
        </div>
      </footer>
    </div>
  );
}

export default LandingPage;
