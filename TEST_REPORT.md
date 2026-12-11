# NEXUS AI — Test Report

**Audit date:** 2026-12-11  
**Status:** Core static/unit checks pass. Live Gemini, Firebase sync, and hosted Vercel verification are not certified by this run.

## Latest executed checks

| Check | Result |
|---|---|
| `npm test` | PASS — 45 passed, 11 skipped (56 total) |
| `npm run lint` | PASS — TypeScript check |
| `npm run build:api` | PASS |
| `npm run lint:rules` | PASS |
| `npm run build` | PASS — Vite production build; warns that Three.js and Firebase vendor chunks exceed 500 kB |
| `npm audit` | PASS — 0 known vulnerabilities |
| Page-aware PDF regression tests | PASS in Vitest, including multiple content streams and a blank first page |
| Page-less document citation tests | PASS — no estimated pages emitted for TXT/MD/CSV/DOCX |
| Mocked Gemini HTTP 429 handling | PASS — no 20-second same-model retry; daily quota errors now say waiting will not restore quota |
| `/api/health` upload/storage metadata | PASS — reports 3 MB and local cosine storage when Firebase is unset |
| Local production-mode browser smoke test | PASS — dashboard renders `Welcome back, Guest` without Firebase configuration |
| Configured Gemini key scan of `dist/` | PASS — the local configured key was not present in the frontend bundle |
| Live Gemini repeat | BLOCKED — provider returned HTTP 429 for the free-tier daily request quota |

The 11 skipped tests are provider-dependent integration/performance tests. They now require `RUN_LIVE_GEMINI_TESTS=true` as well as a configured key so ordinary `npm test` does not unexpectedly consume API quota. To intentionally run them, set that environment variable and run the test command; the current key's daily quota was exhausted during this audit.

## Workflows verified in this run

- PDF page extraction uses the PDF page tree, not the number of content streams.
- Citations preserve page 2 after an empty page 1.
- Non-PDF or page-less sources do not receive invented page references.
- Browser/API upload validation uses a 3 MB file limit to stay within Vercel's request-body limit after base64 encoding.
- The `.env.example` Gemini value is a placeholder, not a credential.
- Production client bundle scan found no match for the locally configured Gemini key.
- Provider HTTP 429 responses no longer incur the old long same-model retry wait; distinct configured fallback models are attempted immediately.
- Daily quota errors are distinguished from short retry windows instead of telling users to wait a few seconds when that cannot help.

## Previously executed checks (not repeated after the latest changes)

Prior audit runs recorded a browser TXT upload, live cited RAG answer, study-deck generation, deletion, and successful live Gemini chat/streaming. Those upload/provider workflows were not repeated after the latest PDF/page-number and upload-limit changes.

## Blocked or not executed

- Current live Gemini RAG/stream/study integration: NOT RE-RUN to avoid further quota consumption; the prior real provider attempt returned HTTP 429 for the daily free-tier quota. Do not treat skipped tests as passed.
- Firebase Auth sign-up/login, token renewal, Firestore reads/writes, security-rule emulator tests, and production domain authorization: NOT EXECUTED in this run.
- Hosted Vercel deployment and real browser upload at the 3 MB boundary: NOT EXECUTED.
- Full page-by-page desktop/tablet/mobile interaction and browser-console/network audit: NOT EXECUTED; only the guest-dashboard smoke path was checked.
- OCR quality across arbitrary scanned/encrypted PDFs: NOT EXECUTED with Gemini in this run.
- External OAuth integrations: NOT IMPLEMENTED; the UI presents these as unavailable.

## Limitations

- Guest data persists in browser LocalStorage and is subject to browser storage quotas.
- Firestore synchronization is optional and its production paths need a configured Firebase project and separate integration testing.
- Scanned PDFs require Gemini OCR; latency and availability depend on provider quota.
- The current Vite build succeeds but reports large Firebase and Three.js chunks.
- Previously stored PDF chunks created by the former lightweight parser may carry inaccurate page metadata. Re-uploading the original PDF is required to extract fresh page-accurate chunks; the source binary is not retained for reprocessing.
