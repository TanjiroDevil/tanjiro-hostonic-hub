# Architecture

- API catalog metadata lives only in `plugins/**/*.js`; the existing CommonJS dispatcher scans these files on each request, so file additions and deletions cannot leave a cached catalog.
- A plugin's category is its folder name under `plugins/` (`plugins/ai/gemini.js` -> `ai`), not a metadata field. Adding `plugins/<new-category>/x.js` publishes that category everywhere with no other edit; a plugin directly in `plugins/` belongs to `general`. Display labels are derived from the key in `src/data/api-catalog.ts` (`formatCategoryLabel`).
- All catalog screens consume the shared live-catalog query without static or browser-storage fallbacks, so documentation cannot advertise removed endpoints.
- One unusable plugin file must never take the API down. A file that throws while loading (syntax error, unknown identifier, missing dependency), exports incomplete metadata, or repeats an existing route is skipped and logged, the rest keep serving, and `/api/list` reports them in an optional `skipped` array that the catalog page shows as a warning.
