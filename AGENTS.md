# Architecture

- API catalog metadata lives only in `plugins/**/*.js`; the existing CommonJS dispatcher scans these files on each request, so file additions and deletions cannot leave a cached catalog.
- All catalog screens consume the shared live-catalog query without static or browser-storage fallbacks, so documentation cannot advertise removed endpoints.