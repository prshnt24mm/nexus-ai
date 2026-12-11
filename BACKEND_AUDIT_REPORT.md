# Backend Audit Report

**Audit date:** 2026-12-11  
**Conclusion:** Core API code and production build checks pass, but production readiness is not certified because live provider, Firebase-sync, and hosted Vercel workflows remain unverified.

## Architecture reviewed

- Vercel-compatible TypeScript API routes for health, extraction, embeddings, RAG generation/streaming, study generation, and exports.
- Gemini generation and embeddings remain server-side.
- Firebase Auth/Firestore code remains optional; guest data uses LocalStorage.
- Firestore security rules lint successfully. Rules/Auth/Firestore behavior was not exercised against an emulator or production Firebase project during this run.

## Findings and changes made

1. **PDF page attribution could be wrong.** The previous extractor counted text content streams as pages, which mislabels PDFs that use multiple streams on a page. Replaced it with page-by-page PDF.js extraction, preserving explicit page markers. Regression tests cover multiple streams and a blank first page.
2. **Page-less formats could receive invented page references.** DOCX and ordinary text formats used estimated page counts. They now keep page number `0` (unavailable); citations/UI omit a page label. Legacy non-PDF chunk page numbers are suppressed.
3. **Vercel request limit did not match the advertised 10 MB upload limit.** Files are sent as base64 JSON and Vercel enforces a smaller request-body cap. Client/server upload validation now caps files at 3 MB, with a 4.25 MiB JSON parser limit.
4. **Credential-like value in `.env.example`.** Replaced the value with `YOUR_GEMINI_API_KEY`; the example now has a regression assertion. If the removed value was a real key, rotate it before deployment.
5. **Gemini integration tests ran automatically and exhausted provider quota.** Live tests now require `RUN_LIVE_GEMINI_TESTS=true`. The attempted live rerun returned HTTP 429 for the provider's daily free-tier quota and is reported as blocked.
6. **PDF.js dependency advisory.** Pinned the compatible dependency range to the patched 6.5 release line and declared Node.js `>=22.13.0`. `npm audit` reports zero vulnerabilities.
7. **Health endpoint advertised stale deployment settings.** It now derives upload size from the server limit and reports local vector storage when Firebase is unconfigured.
8. **Provider rate-limit retries made errors unnecessarily slow and misleading.** A Gemini 429 previously waited up to 20 seconds before retrying the same model. It now moves directly to a distinct fallback model (if configured), then returns promptly; daily quota messages no longer suggest that waiting a few seconds will fix exhausted quota.

## Executed verification

| Check | Result |
|---|---|
| `npm test` | PASS — 45 passed, 11 provider-dependent tests skipped |
| `npm run lint` | PASS |
| `npm run build:api` | PASS |
| `npm run lint:rules` | PASS |
| `npm run build` | PASS with large-chunk warnings for Firebase and Three.js vendors |
| `npm audit` | PASS — zero known vulnerabilities |
| Configured Gemini key in `dist/` | Not found |
| PDF multi-stream/blank-page extraction | PASS in tests |
| Health endpoint upload/storage metadata | PASS — 3 MB and local cosine in guest configuration |
| Mocked Gemini HTTP 429 handling | PASS — no long same-model retry; daily quota message is actionable |
| Production-mode local guest dashboard smoke test | PASS — dashboard loaded without Firebase configuration |

## Security and reliability notes

- Gemini API key handling remains server-side; the local configured key did not appear in the built client output.
- Firebase ID-token verification uses Google's signing certificates. The production rate limiter is process-local memory, not shared between Vercel function instances; it is not a distributed abuse-prevention control.
- Guest rate limiting and payload validation are implemented, but hosted rate-limit behavior was not load-tested.
- Gemini RAG routes receive retrieved chunks from the client; this architecture does not provide server-side document storage or independent ownership verification of guest chunks.
- LocalStorage is browser-local and quota-limited. Firebase Firestore sync requires optional configuration.

## Not verified

- Hosted Vercel request transfer, 3 MB boundary, and production function behavior.
- Live Gemini answer/stream/study workflows in this run because the provider daily quota was exhausted.
- Firebase Authentication, Firestore CRUD, rule emulator tests, and production authorized domains.
- OCR quality across arbitrary scanned/encrypted PDFs.
- Complete frontend interaction, responsive-browser, and console/network audit.
- External OAuth connectors; those are not implemented.
