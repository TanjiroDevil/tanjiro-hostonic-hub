# Current work

- [x] Fix Spotify conversion handling and visible errors; verify 29 tests, clean compilation, and desktop/mobile downloads with valid test audio.
- [ ] Verify a real song download on the user's hosting: both external converters currently fail from this sandbox; signed-in Firebase verification is unavailable here.

- [x] Normalize all plugin metadata and scan it on every catalog request.
- [x] Replace static public, documentation, and admin catalogs with the live response.
- [x] Verify addition/removal/restoration locally, documentation, 18 tests, and production build.
- [ ] Vercel redeployment verification awaits a connected deployment service; no connection is available.
- [ ] Signed-in /apis verification awaits an available Firebase session; its page was tested in an isolated browser harness with real API requests.