import React, { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { Play, Loader2, Code2, Server, Zap, Sparkles } from "lucide-react";
import { FALLBACK_CATALOG, type ApiCatalog, type ApiEndpoint } from "../data/api-catalog";
import { PlaygroundModal } from "../components/PlaygroundModal";

function EndpointCard({
  endpoint,
  onTry,
}: {
  endpoint: ApiEndpoint;
  onTry: (ep: ApiEndpoint) => void;
}) {
  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      className="group bg-gray-900/60 backdrop-blur-md border border-gray-700/50 hover:border-blue-500/40 rounded-2xl overflow-hidden transition-colors"
    >
      <div className="p-5 flex items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
              {endpoint.method}
            </span>
            <code className="text-blue-300 text-sm font-mono truncate">{endpoint.path}</code>
          </div>
          {endpoint.description && (
            <p className="text-gray-400 text-sm mt-2">{endpoint.description}</p>
          )}
          {endpoint.parameters.length > 0 && (
            <div className="flex flex-wrap gap-1.5 mt-3">
              {endpoint.parameters.slice(0, 6).map((p) => (
                <span
                  key={p.name}
                  className={`text-[10px] font-mono px-1.5 py-0.5 rounded border ${
                    p.required
                      ? "bg-rose-500/10 border-rose-500/30 text-rose-300"
                      : "bg-gray-800/60 border-gray-700 text-gray-400"
                  }`}
                >
                  {p.name}
                  {p.required && "*"}
                </span>
              ))}
            </div>
          )}
        </div>
        <button
          onClick={() => onTry(endpoint)}
          className="shrink-0 inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-gradient-to-r from-blue-500/20 to-emerald-500/20 hover:from-blue-500/30 hover:to-emerald-500/30 border border-blue-500/40 text-blue-200 text-sm font-semibold transition-all shadow-sm hover:shadow-blue-500/20"
        >
          <Sparkles className="w-4 h-4" />
          Try it out
        </button>
      </div>
    </motion.div>
  );
}

export function DocsPage() {
  const [catalog, setCatalog] = useState<ApiCatalog>(FALLBACK_CATALOG);
  const [total, setTotal] = useState<number>(
    Object.values(FALLBACK_CATALOG).reduce((n, c) => n + c.length, 0)
  );
  const [loading, setLoading] = useState(true);
  const [activeCat, setActiveCat] = useState<string>("all");
  const [activeEndpoint, setActiveEndpoint] = useState<ApiEndpoint | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const r = await fetch("/api/list");
        if (!r.ok) throw new Error("list failed");
        const data = (await r.json()) as { categories: ApiCatalog; totalEndpoints: number };
        if (!cancelled && data?.categories) {
          setCatalog(data.categories);
          setTotal(data.totalEndpoints);
        }
      } catch {
        // fallback already set
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const categories = Object.keys(catalog);
  const visible: [string, ApiEndpoint[]][] =
    activeCat === "all"
      ? Object.entries(catalog)
      : Object.entries(catalog).filter(([c]) => c === activeCat);

  return (
    <div className="min-h-screen pt-24 pb-16 px-4">
      <div className="container mx-auto max-w-5xl">
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="text-center mb-10"
        >
          <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-blue-500/10 border border-blue-500/30 text-blue-300 text-xs mb-4">
            <Server className="w-3 h-3" />
            Unified Dispatcher · One Serverless Function
          </div>
          <h1 className="text-4xl md:text-5xl font-bold text-white mb-3">
            API <span className="text-blue-400">Playground</span>
          </h1>
          <p className="text-gray-400 max-w-2xl mx-auto">
            استكشف واختبر جميع الـ endpoints مباشرة من المتصفح — بضغطة زر.
          </p>
          <div className="flex items-center justify-center gap-3 mt-5 text-sm">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-gray-800/60 border border-gray-700 text-gray-300">
              <Code2 className="w-3.5 h-3.5" /> {total} endpoint{total === 1 ? "" : "s"}
            </span>
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-gray-800/60 border border-gray-700 text-gray-300">
              <Zap className="w-3.5 h-3.5" /> {categories.length} categories
            </span>
            {loading && (
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-gray-800/60 border border-gray-700 text-gray-400">
                <Loader2 className="w-3 h-3 animate-spin" /> loading…
              </span>
            )}
          </div>
        </motion.div>

        <div className="flex flex-wrap items-center gap-2 mb-6">
          <button
            onClick={() => setActiveCat("all")}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
              activeCat === "all"
                ? "bg-blue-500/20 border-blue-500/50 text-blue-200"
                : "bg-gray-800/60 border-gray-700 text-gray-300 hover:bg-gray-700/60"
            }`}
          >
            All
          </button>
          {categories.map((c) => (
            <button
              key={c}
              onClick={() => setActiveCat(c)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors capitalize ${
                activeCat === c
                  ? "bg-blue-500/20 border-blue-500/50 text-blue-200"
                  : "bg-gray-800/60 border-gray-700 text-gray-300 hover:bg-gray-700/60"
              }`}
            >
              {c} ({catalog[c]?.length || 0})
            </button>
          ))}
        </div>

        <div className="space-y-8">
          {visible.map(([cat, items]) => (
            <section key={cat}>
              <h2 className="text-xl font-bold text-white capitalize mb-3 flex items-center gap-2">
                <span className="w-1.5 h-6 bg-blue-500 rounded-full" />
                {cat}
                <span className="text-xs text-gray-500 font-normal">({items.length})</span>
              </h2>
              <div className="space-y-3">
                {items.map((ep) => (
                  <EndpointCard
                    key={`${ep.category}/${ep.name}`}
                    endpoint={ep}
                    onTry={setActiveEndpoint}
                  />
                ))}
              </div>
            </section>
          ))}
        </div>
      </div>

      <PlaygroundModal
        endpoint={activeEndpoint}
        open={!!activeEndpoint}
        onClose={() => setActiveEndpoint(null)}
      />
    </div>
  );
}

export default DocsPage;
