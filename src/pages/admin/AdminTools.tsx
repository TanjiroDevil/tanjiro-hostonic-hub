import React, { useEffect, useState } from 'react';
import { Power, RefreshCw, Zap } from 'lucide-react';
import { adminApi } from '../../lib/admin-api';

interface Endpoint {
  name: string;
  category: string;
  method: string;
  path: string;
  description: string;
}

export function AdminTools() {
  const [endpoints, setEndpoints] = useState<Endpoint[]>([]);
  const [state, setState] = useState<Record<string, boolean>>({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch('/api/list');
      if (!response.ok) throw new Error(`Could not load the endpoint list (${response.status}).`);
      const catalog = await response.json().catch(() => null);
      if (!catalog || !catalog.categories) throw new Error('The endpoint list could not be read.');
      const list: Endpoint[] = Object.values(catalog?.categories || {})
        .flat()
        .filter((e): e is Endpoint => Boolean(e && (e as Endpoint).path && !(e as Endpoint).path.startsWith('/api/admin/')));
      list.sort((a, b) => a.path.localeCompare(b.path));
      setEndpoints(list);
      const tools = await adminApi.tools();
      setState(tools.tools || {});
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load the tools.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const toggle = async (id: string) => {
    const next = !(state[id] !== false);
    setBusy(id);
    setError(null);
    try {
      const result = await adminApi.toggleTool(id, next);
      setState((prev) => ({ ...prev, [result.id]: result.enabled }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not change that tool.');
    } finally {
      setBusy(null);
    }
  };

  const isOn = (id: string) => state[id] !== false;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold text-white">Tools</h1>
          <p className="text-gray-400 mt-1">Turn any endpoint on or off for everyone. Changes apply within 30 seconds.</p>
        </div>
        <button
          onClick={() => void load()}
          className="inline-flex items-center gap-2 bg-gray-800/60 hover:bg-gray-700/60 border border-gray-700/50 text-gray-200 px-4 py-2 rounded-lg text-sm transition-colors"
        >
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {error && (
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 text-red-300 px-4 py-3 text-sm">
          {error}
        </div>
      )}

      <div className="bg-gray-800/40 backdrop-blur-sm rounded-xl border border-gray-700/50 overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-gray-400">Loading endpoints…</div>
        ) : endpoints.length === 0 ? (
          <div className="p-8 text-center text-gray-400">No endpoints found.</div>
        ) : (
          <ul className="divide-y divide-gray-700/50">
            {endpoints.map((endpoint) => {
              const on = isOn(endpoint.path);
              return (
                <li key={endpoint.path} className="flex items-center justify-between gap-4 px-6 py-4">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <Zap className={`h-4 w-4 ${on ? 'text-blue-500' : 'text-gray-500'}`} />
                      <span className="text-sm font-mono text-gray-200 truncate">{endpoint.path}</span>
                      <span className="text-[11px] uppercase tracking-wide text-gray-500">{endpoint.method}</span>
                    </div>
                    <p className="text-xs text-gray-500 mt-1 truncate">{endpoint.description}</p>
                  </div>
                  <button
                    onClick={() => void toggle(endpoint.path)}
                    disabled={busy === endpoint.path}
                    aria-pressed={on}
                    aria-label={`${on ? 'Disable' : 'Enable'} ${endpoint.path}`}
                    className={`shrink-0 inline-flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors disabled:opacity-60 ${
                      on
                        ? 'bg-blue-500/15 border-blue-500/40 text-blue-300 hover:bg-blue-500/25'
                        : 'bg-gray-700/30 border-gray-600/50 text-gray-400 hover:bg-gray-700/50'
                    }`}
                  >
                    <Power className="h-3.5 w-3.5" />
                    {on ? 'On' : 'Off'}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}

export default AdminTools;
