import React, { useCallback, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { Link2, Upload, Loader2, Copy, Check, ExternalLink, ImageIcon, X } from 'lucide-react';
import { toast } from 'sonner';

const MAX_BYTES = 4 * 1024 * 1024; // the API caps a file at 4 MB

// The server refuses anything else, so the picker says so before the upload.
// SVG is excluded on purpose: an SVG can carry script and would be published as
// a public link.
const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'image/bmp', 'image/avif'];
const ALLOWED_ACCEPT = ALLOWED_TYPES.join(',');

interface UploadResult {
  url: string;
  filename: string;
  size: number;
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

export function ImageToLinkPage() {
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<UploadResult | null>(null);
  const [copied, setCopied] = useState(false);
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const pick = useCallback((picked: File | null) => {
    setError(null);
    setResult(null);
    if (!picked) return;
    if (picked.size > MAX_BYTES) {
      setError(`الملف ${formatSize(picked.size)} — الحد الأقصى 4 ميجا.`);
      setFile(null);
      setPreview(null);
      return;
    }
    if (!ALLOWED_TYPES.includes(picked.type) || /\.svg$/i.test(picked.name)) {
      setError('هذا النوع غير مسموح. المسموح: JPG، PNG، GIF، WEBP، BMP، AVIF.');
      setFile(null);
      setPreview(null);
      return;
    }
    setFile(picked);
    setPreview(picked.type.startsWith('image/') ? URL.createObjectURL(picked) : null);
  }, []);

  const upload = async () => {
    if (!file) return;
    setLoading(true);
    setError(null);
    setResult(null);
    try {
      const form = new FormData();
      form.append('file', file, file.name);
      const res = await fetch('/api/tools/upload', { method: 'POST', body: form });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data || data.status !== 'success') {
        throw new Error((data && data.message) || `فشل الرفع (${res.status})`);
      }
      setResult({ url: data.url, filename: data.filename, size: data.size });
      toast.success('تم رفع الملف، الرابط جاهز.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر رفع الملف.');
    } finally {
      setLoading(false);
    }
  };

  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
      toast.success('تم نسخ الرابط');
    } catch {
      toast.error('فشل النسخ');
    }
  };

  const reset = () => {
    setFile(null);
    setPreview(null);
    setResult(null);
    setError(null);
    if (inputRef.current) inputRef.current.value = '';
  };

  return (
    <div className="min-h-screen relative overflow-hidden" data-page="image-to-link">
      {/* One continuous glow and grid for the whole page, the same layer Home,
          the APIs and Tools pages use, so nothing draws an edge. */}
      <div className="page-aurora page-aurora--compact" aria-hidden="true">
        <span />
        <span />
        <span />
      </div>
      <div className="page-grid" aria-hidden="true" />

      <section className="relative container mx-auto px-4 pt-24 pb-12">
        <motion.div
          initial={{ opacity: 0, y: -20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5 }}
          className="text-center max-w-3xl mx-auto"
        >
          <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-gradient-to-br from-blue-500/20 to-cyan-500/20 border border-blue-500/30 mb-6">
            <Link2 className="h-8 w-8 text-blue-400" />
          </div>
          <h1 className="text-4xl md:text-5xl font-bold text-white mb-4">
            Image to <span className="bg-gradient-to-r from-blue-400 to-cyan-400 bg-clip-text text-transparent">Link</span>
          </h1>
          <p className="text-gray-400 text-lg">
            ارفع صورة أو ملفاً واحصل على رابط جاهز للمشاركة.
          </p>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, delay: 0.1 }}
          className="mt-10 max-w-2xl mx-auto bg-gray-900/40 backdrop-blur-md border border-gray-700/40 rounded-2xl p-6 shadow-xl"
        >
          <div
            onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              pick(e.dataTransfer.files?.[0] || null);
            }}
            onClick={() => inputRef.current?.click()}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') inputRef.current?.click(); }}
            data-dropzone="true"
            className={`cursor-pointer rounded-2xl border-2 border-dashed p-8 text-center transition-colors ${
              dragging ? 'border-blue-500/70 bg-blue-500/5' : 'border-gray-700/60 hover:border-blue-500/50'
            }`}
          >
            {preview ? (
              <img src={preview} alt="preview" className="mx-auto max-h-48 rounded-xl object-contain" data-preview="true" />
            ) : (
              <div className="flex flex-col items-center gap-3 text-gray-400">
                <div className="w-12 h-12 rounded-xl bg-blue-500/10 border border-blue-500/30 flex items-center justify-center">
                  {file ? <ImageIcon className="h-6 w-6 text-blue-300" /> : <Upload className="h-6 w-6 text-blue-300" />}
                </div>
                <p className="text-sm text-gray-300">اسحب الملف هنا أو اضغط للاختيار</p>
                <p className="text-xs text-gray-500">صورة (JPG، PNG، GIF، WEBP) حتى 4 ميجا</p>
              </div>
            )}
            <input
              ref={inputRef}
              type="file"
              accept={ALLOWED_ACCEPT}
              className="hidden"
              onChange={(e) => pick(e.target.files?.[0] || null)}
              data-input="file"
            />
          </div>

          {file && (
            <div className="mt-4 flex items-center gap-3 text-sm">
              <span className="text-gray-300 truncate flex-1">{file.name}</span>
              <span className="text-gray-500 text-xs shrink-0">{formatSize(file.size)}</span>
              <button onClick={reset} aria-label="إزالة الملف" className="p-1 rounded-lg text-gray-400 hover:text-rose-300 transition-colors">
                <X className="h-4 w-4" />
              </button>
            </div>
          )}

          <button
            onClick={upload}
            disabled={!file || loading}
            data-action="upload-submit"
            className="mt-5 w-full inline-flex items-center justify-center gap-2 bg-gradient-to-r from-blue-600 to-cyan-600 hover:from-blue-500 hover:to-cyan-500 disabled:opacity-50 disabled:cursor-not-allowed text-white font-medium px-6 py-2.5 rounded-lg transition-all shadow-lg shadow-blue-500/20 hover:shadow-blue-500/40"
          >
            {loading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                جاري الرفع…
              </>
            ) : (
              <>
                <Upload className="h-4 w-4" />
                احصل على الرابط
              </>
            )}
          </button>

          {error && (
            <div role="alert" data-state="error" className="mt-4 bg-red-500/10 border border-red-500/30 text-red-300 rounded-xl px-4 py-3 text-sm">
              {error}
            </div>
          )}

          {result && (
            <div data-state="success" className="mt-4 rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-4">
              <p className="text-xs text-emerald-300 mb-2">الرابط جاهز — انسخه أو افتحه:</p>
              <div className="flex items-center gap-2 rounded-lg bg-gray-950/70 border border-gray-700 px-3 py-2">
                <a
                  href={result.url}
                  target="_blank"
                  rel="noreferrer"
                  className="text-xs font-mono text-blue-300 truncate flex-1 hover:underline"
                  data-result-url={result.url}
                >
                  {result.url}
                </a>
                <button onClick={() => copy(result.url)} aria-label="نسخ الرابط" className="shrink-0 inline-flex items-center gap-1 px-2 py-1 rounded bg-gray-800 hover:bg-gray-700 text-gray-200 text-[11px] transition-colors">
                  {copied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                  Copy
                </button>
                <a href={result.url} target="_blank" rel="noreferrer" aria-label="فتح الرابط" className="shrink-0 p-1.5 rounded bg-gray-800 hover:bg-gray-700 text-gray-200 transition-colors">
                  <ExternalLink className="w-3 h-3" />
                </a>
              </div>
              <p className="text-[11px] text-gray-500 mt-2">
                {result.filename} · {formatSize(result.size)} · الرابط عام، أي شخص يفتحه يشوف الملف، ويبقى من شهر إلى سنة.
              </p>
            </div>
          )}
        </motion.div>

        <p className="mt-6 text-center text-xs text-gray-500">
          نفس الخدمة متاحة للبوتات والمشاريع عبر <code className="text-blue-300 font-mono">POST /api/tools/upload</code>
        </p>
      </section>
    </div>
  );
}

export default ImageToLinkPage;
