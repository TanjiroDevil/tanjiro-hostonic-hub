import React, { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { motion } from "framer-motion";
import { Code2, Copy, ChevronDown, Loader2, RefreshCw, Sparkles, Zap } from "lucide-react";
import { toast } from "sonner";
import { formatCategoryLabel } from "../data/api-catalog";
import { useApiCatalog } from "../hooks/use-api-catalog";
import { PlaygroundModal } from "./PlaygroundModal";

export function ApiCatalogView({ title = "Hostonic APIs", admin = false }: { title?: string; admin?: boolean }) {
  const { data, isPending, isError, error, isFetching, refetch } = useApiCatalog();
  const [params, setParams] = useSearchParams();
  const [testingPath, setTestingPath] = useState<string | null>(null);
  // Never show cached rows while a refresh has failed.
  const catalog = isError ? {} : data?.categories ?? {};
  const skipped = isError ? [] : data?.skipped ?? [];
  const endpoints = Object.values(catalog).flat();
  const selected = endpoints.find((ep) => `${ep.method} ${ep.path}` === params.get("endpoint"));
  const testing = endpoints.find((ep) => `${ep.method} ${ep.path}` === testingPath) ?? null;
  const search = params.get("q") ?? "";
  const categoryFilter = params.get("category") ?? "all";
  const visible = Object.entries(catalog).filter(([category]) => categoryFilter === "all" || categoryFilter === category)
    .map(([category, items]) => [category, items.filter((ep) =>
      `${ep.name} ${ep.path} ${ep.description}`.toLowerCase().includes(search.toLowerCase()))] as const)
    .filter(([, items]) => items.length);

  function updateParam(key: string, value: string) {
    setParams((previous) => {
      const next = new URLSearchParams(previous);
      if (value) next.set(key, value); else next.delete(key);
      return next;
    }, { replace: true });
  }

  async function copyUrl(path: string) {
    try {
      await navigator.clipboard.writeText(new URL(path, window.location.origin).href);
      toast.success("URL copied");
    } catch { toast.error("Unable to copy URL"); }
  }

  return (
    <div className={admin ? "space-y-6" : "min-h-screen pt-24 pb-16 px-4"}>
      <div className="container mx-auto max-w-5xl relative">
        <div className="relative z-10">
          <header className="text-center mb-10">
            <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-blue-500/10 border border-blue-500/30 text-blue-300 text-xs mb-4">
              <Zap className="w-3 h-3" /> Live plugin catalog
            </div>
            <h1 className="text-4xl md:text-5xl font-bold text-white mb-3">{title}</h1>
            <p className="text-gray-400 max-w-2xl mx-auto">Explore the available endpoints, read their documentation, and test requests directly.</p>
            {admin && <p className="text-blue-300 text-sm mt-3">This catalog is read-only. Add, edit, or remove plugin files to change the available APIs.</p>}
            {!isPending && !isError && <p className="text-gray-300 text-sm mt-5" data-testid="catalog-count">{endpoints.length} endpoints · {Object.keys(catalog).length} categories</p>}
          </header>

          {!isPending && skipped.length > 0 && (
            <div role="status" className="mb-6 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-amber-100">
              <p className="text-sm font-semibold mb-2">
                {skipped.length === 1 ? "1 plugin file was skipped" : `${skipped.length} plugin files were skipped`}. Everything else still works.
              </p>
              <ul className="space-y-1">
                {skipped.slice(0, 5).map((entry) => (
                  <li key={entry.file} className="text-xs break-all">
                    <code className="font-mono text-amber-200">plugins/{entry.file}</code>
                    <span className="text-amber-100/80">: {entry.reason}</span>
                  </li>
                ))}
              </ul>
              {skipped.length > 5 && <p className="text-xs mt-2 text-amber-100/70">and {skipped.length - 5} more.</p>}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3 mb-6">
            <input aria-label="Search endpoints" value={search} onChange={(event) => updateParam("q", event.target.value)} placeholder="Search endpoints…"
              className="flex-1 min-w-48 px-4 py-2.5 rounded-lg bg-gray-900/70 border border-gray-700 text-gray-100 text-sm focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500/40 transition-colors" />
            <button onClick={() => refetch()} disabled={isFetching} className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-blue-500/15 border border-blue-500/40 text-blue-200 text-sm hover:bg-blue-500/25 disabled:opacity-50 transition-colors">
              <RefreshCw className={`w-4 h-4 ${isFetching ? "animate-spin" : ""}`} /> Refresh catalog
            </button>
          </div>
          {!isError && !isPending && <nav aria-label="API categories" className="flex flex-wrap gap-2 mb-7">
            {["all", ...Object.keys(catalog)].map((category) => <button key={category} aria-pressed={categoryFilter === category}
              onClick={() => updateParam("category", category === "all" ? "" : category)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${categoryFilter === category ? "bg-blue-500/20 border-blue-500/50 text-blue-200" : "bg-gray-800/60 border-gray-700 text-gray-300 hover:bg-gray-700/60"}`}>
              {category === "all" ? "All" : formatCategoryLabel(category)}
            </button>)}
          </nav>}

          {isPending ? <div role="status" className="flex items-center justify-center gap-3 py-16 text-gray-300"><Loader2 className="w-6 h-6 animate-spin text-blue-400" /> Loading API catalog…</div>
            : isError ? <div role="alert" className="p-6 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-200"><p>{error.message}</p><p className="text-sm mt-2">No fallback endpoints are shown. Retry using Refresh catalog.</p></div>
            : visible.length === 0 ? <p className="text-center py-16 text-gray-400">{endpoints.length ? "No endpoints match your filters." : "No API endpoints are currently available."}</p>
            : <div className="space-y-8">{visible.map(([category, items]) => <section key={category} aria-label={`${formatCategoryLabel(category)} endpoints`}>
              <h2 className="text-xl font-bold text-white mb-3 flex items-center gap-2"><span className="w-1.5 h-6 bg-blue-500 rounded-full" />{formatCategoryLabel(category)}<span className="text-xs text-gray-500 font-normal">({items.length})</span></h2>
              <div className="space-y-3">{items.map((ep) => {
                const id = `${ep.method} ${ep.path}`;
                const expanded = selected === ep;
                const query = new URLSearchParams(ep.parameters.filter((p) => p.required).map((p) => [p.name, `YOUR_${p.name.toUpperCase()}`])).toString();
                const requestUrl = ep.path + (query ? `?${query}` : "");
                // A file field cannot travel in a query string: show the
                // multipart call the endpoint actually accepts.
                const fileParam = ep.parameters.find((p) => /^(image|file|photo|upload|audio|video)/i.test(p.name));
                const isFileUpload = !!fileParam && (ep.method === "POST" || ep.method === "PUT");
                const example = isFileUpload
                  ? `curl -X ${ep.method} ${typeof window === "undefined" ? "" : window.location.origin}${ep.path} \\\n  -F "${fileParam!.name}=@photo.png"`
                  : `fetch(${JSON.stringify(requestUrl)}, { method: ${JSON.stringify(ep.method)} })\n  .then(response => response.json())\n  .then(data => console.log(data));`;
                return <motion.article key={id} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} aria-label={id} data-testid="endpoint-card"
                  className="bg-gray-900/60 backdrop-blur-md border border-gray-700/50 hover:border-blue-500/40 hover:-translate-y-0.5 hover:shadow-[0_18px_40px_-24px_rgba(37,99,235,0.55)] rounded-2xl overflow-hidden transition-all duration-300">
                  <div className="p-5">
                    <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0 flex-1"><div className="flex items-center gap-2 flex-wrap"><span className="text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">{ep.method}</span><h3 className="text-white font-semibold">{ep.name}</h3></div>
                        <code className="text-blue-300 text-sm font-mono break-all block mt-2">{ep.path}</code><p className="text-gray-400 text-sm mt-2">{ep.description}</p></div>
                      <div className="flex flex-wrap gap-2 sm:justify-end">
                        <button aria-label={`Copy URL for ${ep.name}`} onClick={() => copyUrl(ep.path)} className="p-2 rounded-lg bg-gray-800/60 border border-gray-700 text-gray-300 hover:text-blue-300 transition-colors"><Copy className="w-4 h-4" /></button>
                        <button onClick={() => setTestingPath(id)} className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-gradient-to-r from-blue-500/20 to-emerald-500/20 hover:from-blue-500/30 hover:to-emerald-500/30 border border-blue-500/40 text-blue-200 text-sm font-semibold transition-all"><Sparkles className="w-4 h-4" /> Try it out</button>
                      </div>
                    </div>
                    <button aria-expanded={expanded} onClick={() => updateParam("endpoint", expanded ? "" : id)} className="inline-flex items-center gap-2 mt-4 text-sm text-blue-300 hover:text-blue-200 transition-colors"><Code2 className="w-4 h-4" /> Documentation <ChevronDown className={`w-4 h-4 ${expanded ? "rotate-180" : ""}`} /></button>
                  </div>
                  {expanded && <div className="p-5 border-t border-gray-700/50 bg-gray-950/40 space-y-5">
                    <div><h4 className="font-semibold text-gray-200 mb-3">Parameters</h4>{ep.parameters.length === 0 ? <p className="text-sm text-gray-400">No parameters required.</p> : <dl className="space-y-3">{ep.parameters.map((p) => <div key={p.name} className="flex flex-wrap gap-x-3 gap-y-1"><dt className="text-blue-300 font-mono text-sm">{p.name}</dt><dd className={`text-xs ${p.required ? "text-rose-300" : "text-gray-500"}`}>{p.required ? "Required" : "Optional"}</dd><dd className="w-full text-gray-400 text-sm">{p.description}</dd></div>)}</dl>}</div>
                    <div><h4 className="font-semibold text-gray-200 mb-3">Request example</h4><pre className="text-xs font-mono text-gray-300 bg-black/40 border border-gray-700/50 p-4 rounded-lg overflow-x-auto"><code>{example}</code></pre><p className="text-xs text-gray-500 mt-2">Replace parameter placeholders with your values. Use the playground to inspect the actual response.</p></div>
                  </div>}
                </motion.article>;
              })}</div>
            </section>)}</div>}
        </div>
      </div>
      <PlaygroundModal endpoint={testing} open={!!testing} onClose={() => setTestingPath(null)} />
    </div>
  );
}
