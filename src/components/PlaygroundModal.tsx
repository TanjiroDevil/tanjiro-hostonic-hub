import React, { useEffect, useMemo, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { X, Play, Copy, Check, Loader2, Upload, Link2, FileText } from "lucide-react";
import { toast } from "sonner";
import { formatCategoryLabel } from "../data/api-catalog";
import type { ApiEndpoint, ApiParameter } from "../data/api-catalog";

type InputKind = "text" | "textarea" | "number" | "url" | "file" | "file-or-url" | "select";

interface FieldConfig {
  kind: InputKind;
  options?: string[];
  placeholder?: string;
}

const SELECT_HINTS: Record<string, string[]> = {
  format: ["json", "blob"],
  quality: ["low", "medium", "high"],
  size: ["small", "medium", "large"],
  type: ["mp3", "mp4"],
};

function inferField(p: ApiParameter, method: string): FieldConfig {
  const n = p.name.toLowerCase();
  if (SELECT_HINTS[n]) return { kind: "select", options: SELECT_HINTS[n] };
  const fileish = /^(image|file|photo|upload|audio|video)/.test(n) || /imageurl$/i.test(n);
  if (fileish) {
    // A write endpoint that takes the file itself has nothing useful to put in
    // a URL box, so it gets the picker only.
    if (method === "POST" || method === "PUT" || method === "PATCH")
      return { kind: "file", placeholder: "اختر ملفاً للرفع…" };
    return { kind: "file-or-url", placeholder: "https://... أو ارفع ملف" };
  }
  if (/(^|_)url$|link$/.test(n)) return { kind: "url", placeholder: "https://..." };
  if (/(prompt|message|text|content|body)/.test(n))
    return { kind: "textarea", placeholder: p.description || p.name };
  if (/(limit|count|num|max|min|size|page)/.test(n))
    return { kind: "number", placeholder: p.name };
  return { kind: "text", placeholder: p.description || p.name };
}

type FieldValue = { text: string; file: File | null; mode: "url" | "file" };

function syntaxHighlight(json: string): string {
  return json
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(
      /("(\\u[\dA-Fa-f]{4}|\\[^u]|[^\\"])*"(\s*:)?|\b(true|false|null)\b|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)/g,
      (match) => {
        let cls = "text-amber-300";
        if (/^"/.test(match)) cls = /:$/.test(match) ? "text-sky-300" : "text-emerald-300";
        else if (/true|false/.test(match)) cls = "text-pink-300";
        else if (/null/.test(match)) cls = "text-rose-300";
        return `<span class="${cls}">${match}</span>`;
      }
    );
}

export function PlaygroundModal({
  endpoint,
  open,
  onClose,
}: {
  endpoint: ApiEndpoint | null;
  open: boolean;
  onClose: () => void;
}) {
  const [values, setValues] = useState<Record<string, FieldValue>>({});
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState<number | null>(null);
  const [duration, setDuration] = useState<number | null>(null);
  const [response, setResponse] = useState<unknown>(null);
  const [contentType, setContentType] = useState<string>("");
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [copiedRes, setCopiedRes] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);

  const fields = useMemo(() => {
    if (!endpoint) return [] as (ApiParameter & { cfg: FieldConfig })[];
    return endpoint.parameters.map((p) => ({ ...p, cfg: inferField(p, endpoint.method) }));
  }, [endpoint]);

  useEffect(() => {
    if (open && endpoint) {
      const initial: Record<string, FieldValue> = {};
      for (const p of endpoint.parameters) {
        initial[p.name] = { text: "", file: null, mode: "url" };
      }
      setValues(initial);
      setStatus(null);
      setDuration(null);
      setResponse(null);
      setContentType("");
    }
  }, [open, endpoint]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    if (open) document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!endpoint) return null;

  const hasFileUpload = fields.some((f) => {
    const v = values[f.name];
    if (!v?.file) return false;
    return f.cfg.kind === "file" || (f.cfg.kind === "file-or-url" && v.mode === "file");
  });

  const previewUrl = (() => {
    const qs = new URLSearchParams();
    for (const f of fields) {
      const v = values[f.name];
      if (!v) continue;
      if (f.cfg.kind === "file" || (f.cfg.kind === "file-or-url" && v.mode === "file")) continue;
      if (v.text.trim()) qs.set(f.name, v.text.trim());
    }
    const s = qs.toString();
    return s ? `${endpoint.path}?${s}` : endpoint.path;
  })();

  const setVal = (name: string, patch: Partial<FieldValue>) =>
    setValues((prev) => ({
      ...prev,
      [name]: { ...(prev[name] || { text: "", file: null, mode: "url" }), ...patch },
    }));

  const send = async () => {
    const missing = fields
      .filter((f) => {
        if (!f.required) return false;
        const v = values[f.name];
        if (!v) return true;
        if (f.cfg.kind === "file") return !v.file;
        if (f.cfg.kind === "file-or-url" && v.mode === "file") return !v.file;
        return !v.text.trim();
      })
      .map((f) => f.name);
    if (missing.length) {
      toast.error(`الحقول المطلوبة: ${missing.join(", ")}`);
      return;
    }

    setLoading(true);
    setStatus(null);
    setDuration(null);
    setResponse(null);
    setContentType("");

    const t0 = performance.now();
    try {
      let url = endpoint.path;
      const init: RequestInit = { method: endpoint.method };

      if (hasFileUpload) {
        const fd = new FormData();
        for (const f of fields) {
          const v = values[f.name];
          if (!v) continue;
          if ((f.cfg.kind === "file" || f.cfg.kind === "file-or-url") && v.file) {
            fd.append(f.name, v.file);
          } else if (v.text.trim()) {
            fd.append(f.name, v.text.trim());
          }
        }
        init.method = endpoint.method === "GET" ? "POST" : endpoint.method;
        init.body = fd;
      } else {
        const qs = new URLSearchParams();
        for (const f of fields) {
          const v = values[f.name];
          if (v?.text.trim()) qs.set(f.name, v.text.trim());
        }
        const s = qs.toString();
        if (s) url = `${endpoint.path}?${s}`;
      }

      const r = await fetch(url, init);
      const t1 = performance.now();
      const ct = r.headers.get("content-type") || "";
      setContentType(ct);
      let parsed: unknown;
      if (ct.includes("application/json")) {
        parsed = await r.json();
      } else if (ct.startsWith("text/") || ct.includes("xml") || ct.includes("javascript")) {
        parsed = await r.text();
      } else {
        const blob = await r.blob();
        parsed = {
          _binary: true,
          type: blob.type,
          sizeBytes: blob.size,
          note: "Binary response — not displayed.",
        };
      }
      setStatus(r.status);
      setDuration(Math.round(t1 - t0));
      setResponse(parsed);
    } catch (err) {
      setStatus(0);
      setDuration(Math.round(performance.now() - t0));
      setResponse({ error: err instanceof Error ? err.message : String(err) });
    } finally {
      setLoading(false);
    }
  };

  const copy = async (text: string, which: "url" | "res") => {
    try {
      await navigator.clipboard.writeText(text);
      if (which === "url") {
        setCopiedUrl(true);
        setTimeout(() => setCopiedUrl(false), 1500);
      } else {
        setCopiedRes(true);
        setTimeout(() => setCopiedRes(false), 1500);
      }
      toast.success("تم النسخ");
    } catch {
      toast.error("فشل النسخ");
    }
  };

  const statusColor =
    status === null
      ? "text-gray-400"
      : status >= 200 && status < 300
      ? "text-emerald-400"
      : status >= 400
      ? "text-rose-400"
      : "text-amber-300";

  const statusBadge =
    status === null
      ? "bg-gray-700/40 border-gray-600/50"
      : status >= 200 && status < 300
      ? "bg-emerald-500/15 border-emerald-500/40"
      : status >= 400
      ? "bg-rose-500/15 border-rose-500/40"
      : "bg-amber-500/15 border-amber-500/40";

  const formattedResponse =
    response === null
      ? ""
      : typeof response === "string"
      ? response
      : JSON.stringify(response, null, 2);

  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 bg-black/70 backdrop-blur-sm z-50"
            onClick={onClose}
          />
          <motion.aside
            initial={{ x: "100%" }}
            animate={{ x: 0 }}
            exit={{ x: "100%" }}
            transition={{ type: "spring", damping: 30, stiffness: 260 }}
            className="fixed top-0 right-0 h-full w-full max-w-full md:w-[640px] lg:w-[720px] bg-gray-950/95 backdrop-blur-xl border-l border-gray-700/50 z-50 flex flex-col shadow-2xl overflow-hidden"
            role="dialog"
            aria-modal="true"
            aria-label={`Playground for ${endpoint.path}`}
          >
            <header className="flex items-center justify-between gap-3 p-5 border-b border-gray-700/50">
              <div className="min-w-0">
                <div className="flex items-center gap-2 mb-1">
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                    {endpoint.method}
                  </span>
                  <span className="text-xs text-gray-500 uppercase tracking-wide">
                    {formatCategoryLabel(endpoint.category)}
                  </span>
                </div>
                <code className="text-blue-300 text-sm font-mono truncate block">
                  {endpoint.path}
                </code>
                {endpoint.description && (
                  <p className="text-gray-400 text-xs mt-1 line-clamp-2">
                    {endpoint.description}
                  </p>
                )}
              </div>
              <button
                ref={closeRef}
                onClick={onClose}
                className="shrink-0 p-2 rounded-lg bg-gray-800/60 hover:bg-gray-700/60 border border-gray-700 text-gray-300 transition-colors"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </header>

            <div className="flex-1 min-w-0 overflow-y-auto p-5 space-y-5">
              <section>
                <h3 className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-3">
                  Parameters
                </h3>
                {fields.length === 0 ? (
                  <p className="text-gray-500 text-sm">لا توجد معاملات لهذا الـ endpoint.</p>
                ) : (
                  <div className="space-y-3">
                    {fields.map((f) => {
                      const v = values[f.name] || { text: "", file: null, mode: "url" as const };
                      return (
                        <div key={f.name}>
                          <label className="flex items-center gap-2 text-xs mb-1.5">
                            <span className="font-mono text-blue-300">{f.name}</span>
                            {f.required && (
                              <span className="text-rose-400 text-[10px]">required</span>
                            )}
                            {f.description && (
                              <span className="text-gray-500 truncate">— {f.description}</span>
                            )}
                          </label>

                          {f.cfg.kind === "textarea" && (
                            <textarea
                              value={v.text}
                              onChange={(e) => setVal(f.name, { text: e.target.value })}
                              placeholder={f.cfg.placeholder}
                              rows={3}
                              className="w-full px-3 py-2 rounded-lg bg-gray-900/70 border border-gray-700 text-gray-100 text-sm font-mono focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500/40 transition-colors resize-y"
                            />
                          )}

                          {f.cfg.kind === "select" && (
                            <select
                              value={v.text}
                              onChange={(e) => setVal(f.name, { text: e.target.value })}
                              className="w-full px-3 py-2 rounded-lg bg-gray-900/70 border border-gray-700 text-gray-100 text-sm focus:outline-none focus:border-blue-500"
                            >
                              <option value="">— choose —</option>
                              {f.cfg.options!.map((o) => (
                                <option key={o} value={o}>
                                  {o}
                                </option>
                              ))}
                            </select>
                          )}

                          {(f.cfg.kind === "text" ||
                            f.cfg.kind === "url" ||
                            f.cfg.kind === "number") && (
                            <input
                              type={
                                f.cfg.kind === "number"
                                  ? "number"
                                  : f.cfg.kind === "url"
                                  ? "url"
                                  : "text"
                              }
                              value={v.text}
                              onChange={(e) => setVal(f.name, { text: e.target.value })}
                              placeholder={f.cfg.placeholder}
                              className="w-full px-3 py-2 rounded-lg bg-gray-900/70 border border-gray-700 text-gray-100 text-sm focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500/40 transition-colors"
                            />
                          )}

                          {f.cfg.kind === "file" && (
                            <label className="flex items-center gap-3 px-3 py-2.5 rounded-lg bg-gray-900/70 border border-dashed border-gray-700 hover:border-blue-500/50 cursor-pointer transition-colors">
                              <Upload className="w-4 h-4 text-blue-300" />
                              <span className="text-xs text-gray-300 truncate flex-1">
                                {v.file ? v.file.name : "اختر ملفاً للرفع…"}
                              </span>
                              {v.file && (
                                <span className="text-[10px] text-gray-500 shrink-0">
                                  {(v.file.size / 1024).toFixed(1)} KB
                                </span>
                              )}
                              <input
                                type="file"
                                className="hidden"
                                onChange={(e) => setVal(f.name, { file: e.target.files?.[0] || null })}
                              />
                            </label>
                          )}

                          {f.cfg.kind === "file-or-url" && (
                            <div className="space-y-2">
                              <div className="inline-flex rounded-lg overflow-hidden border border-gray-700 text-xs">
                                <button
                                  type="button"
                                  onClick={() => setVal(f.name, { mode: "url" })}
                                  className={`flex items-center gap-1.5 px-3 py-1.5 transition-colors ${
                                    v.mode === "url"
                                      ? "bg-blue-500/20 text-blue-200"
                                      : "bg-gray-900/60 text-gray-400 hover:bg-gray-800/60"
                                  }`}
                                >
                                  <Link2 className="w-3 h-3" /> URL
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setVal(f.name, { mode: "file" })}
                                  className={`flex items-center gap-1.5 px-3 py-1.5 transition-colors ${
                                    v.mode === "file"
                                      ? "bg-blue-500/20 text-blue-200"
                                      : "bg-gray-900/60 text-gray-400 hover:bg-gray-800/60"
                                  }`}
                                >
                                  <Upload className="w-3 h-3" /> File
                                </button>
                              </div>
                              {v.mode === "url" ? (
                                <input
                                  type="url"
                                  value={v.text}
                                  onChange={(e) => setVal(f.name, { text: e.target.value })}
                                  placeholder={f.cfg.placeholder}
                                  className="w-full px-3 py-2 rounded-lg bg-gray-900/70 border border-gray-700 text-gray-100 text-sm focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500/40 transition-colors"
                                />
                              ) : (
                                <label className="flex items-center gap-3 px-3 py-2.5 rounded-lg bg-gray-900/70 border border-dashed border-gray-700 hover:border-blue-500/50 cursor-pointer transition-colors">
                                  <Upload className="w-4 h-4 text-blue-300" />
                                  <span className="text-xs text-gray-300 truncate flex-1">
                                    {v.file ? v.file.name : "اختر ملفاً للرفع…"}
                                  </span>
                                  {v.file && (
                                    <span className="text-[10px] text-gray-500 shrink-0">
                                      {(v.file.size / 1024).toFixed(1)} KB
                                    </span>
                                  )}
                                  <input
                                    type="file"
                                    className="hidden"
                                    onChange={(e) =>
                                      setVal(f.name, { file: e.target.files?.[0] || null })
                                    }
                                  />
                                </label>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              <section>
                <h3 className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-2">
                  Request URL
                </h3>
                <div className="flex items-center gap-2 rounded-lg bg-gray-900/70 border border-gray-700 px-3 py-2">
                  <code className="text-xs font-mono text-gray-300 flex-1 truncate">
                    {previewUrl}
                  </code>
                  <button
                    onClick={() => copy(window.location.origin + previewUrl, "url")}
                    className="shrink-0 inline-flex items-center gap-1 px-2 py-1 rounded bg-gray-800 hover:bg-gray-700 text-gray-200 text-[11px] transition-colors"
                  >
                    {copiedUrl ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                    Copy
                  </button>
                </div>
                {hasFileUpload && (
                  <p className="text-[11px] text-amber-300/80 mt-1.5">
                    ⚠ ملف مُرفق — سيتم الإرسال كـ FormData (multipart/form-data).
                  </p>
                )}
              </section>

              {(status !== null || loading) && (
                <section>
                  <h3 className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-2 flex items-center gap-2">
                    <FileText className="w-3 h-3" /> Response
                  </h3>
                  <div className="min-w-0 rounded-xl border border-gray-700/60 bg-black/40 overflow-hidden">
                    <div className="flex items-center gap-3 px-4 py-2 border-b border-gray-700/60 text-xs">
                      <span
                        className={`font-bold px-2 py-0.5 rounded border ${statusBadge} ${statusColor}`}
                      >
                        {loading ? "…" : status === 0 ? "ERR" : status}
                      </span>
                      {duration !== null && (
                        <span className="text-gray-400">{duration} ms</span>
                      )}
                      {contentType && (
                        <span className="text-gray-500 truncate ml-auto">{contentType}</span>
                      )}
                      {response !== null && !loading && (
                        <button
                          onClick={() => copy(formattedResponse, "res")}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-gray-800 hover:bg-gray-700 text-gray-200 text-[11px] transition-colors"
                        >
                          {copiedRes ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                          Copy
                        </button>
                      )}
                    </div>
                    {(() => {
                      const link =
                        response && typeof response === "object" && typeof (response as { url?: unknown }).url === "string"
                          ? (response as { url: string }).url
                          : "";
                      if (!link) return null;
                      return (
                        <div className="flex items-center gap-2 px-3 py-2 border-b border-gray-700/60 bg-emerald-500/5">
                          <a href={link} target="_blank" rel="noreferrer" className="text-xs font-mono text-emerald-300 truncate flex-1 min-w-0">
                            {link}
                          </a>
                          <button
                            onClick={() => copy(link, "url")}
                            className="shrink-0 inline-flex items-center gap-1 px-2 py-1 rounded bg-gray-800 hover:bg-gray-700 text-gray-200 text-[11px] transition-colors"
                          >
                            {copiedUrl ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                            Copy link
                          </button>
                        </div>
                      );
                    })()}
                    <pre
                      className="text-xs p-4 w-full overflow-x-auto max-h-[420px] font-mono text-gray-200 leading-relaxed"
                      dangerouslySetInnerHTML={{
                        __html: loading
                          ? '<span class="text-gray-400 inline-flex items-center gap-2">⏳ جاري التنفيذ…</span>'
                          : syntaxHighlight(formattedResponse || '""'),
                      }}
                    />
                  </div>
                </section>
              )}
            </div>

            <footer className="p-4 border-t border-gray-700/50 bg-gray-950/80 flex items-center gap-2">
              <button
                onClick={send}
                disabled={loading}
                className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-gradient-to-r from-blue-500 to-emerald-500 hover:from-blue-400 hover:to-emerald-400 disabled:opacity-60 disabled:cursor-not-allowed text-white text-sm font-semibold shadow-lg shadow-blue-500/20 transition-all"
              >
                {loading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Sending…
                  </>
                ) : (
                  <>
                    <Play className="w-4 h-4" />
                    Send Request
                  </>
                )}
              </button>
              <button
                onClick={onClose}
                className="px-4 py-2.5 rounded-lg bg-gray-800/60 hover:bg-gray-700/60 border border-gray-700 text-gray-300 text-sm transition-colors"
              >
                Close
              </button>
            </footer>
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
}

export default PlaygroundModal;
