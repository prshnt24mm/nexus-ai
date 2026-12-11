# NEXUS AI — Final Project Status

## Status: Not yet production-certified

The existing Gemini + Vercel-compatible architecture and optional Firebase support remain in place. Guest mode is available without Firebase. Core static checks and automated tests pass, but production acceptance criteria are not complete because live Gemini, optional Firebase sync, and hosted Vercel testing were blocked or not executed in this audit.

## Verified in the latest run

- `npm test`: 45 passed, 11 provider-dependent tests skipped.
- `npm run lint`, `npm run build:api`, `npm run lint:rules`, and `npm run build`: passed.
- `npm audit`: zero known vulnerabilities.
- New PDF extraction preserves actual page boundaries across multiple content streams and blank leading pages.
- Page-less documents no longer get estimated page numbers; legacy non-PDF page labels are suppressed.
- Upload limit is 3 MB to fit the Vercel request-body limit after base64 encoding.
- `/api/health` now reports the configured 3 MB limit and local vector storage in guest mode.
- Production-mode local browser smoke test loaded the guest dashboard without Firebase configuration.
- Local configured Gemini key was not found in the generated client bundle.
- `.env.example` contains a placeholder, not a credential-like example value.
- Gemini HTTP 429 handling now avoids the previous long same-model retry wait and explains when daily quota is exhausted.

## Previously recorded, not repeated after the latest code changes

Prior runs verified guest dashboard startup, browser TXT upload, live cited RAG, study-deck generation, deletion, and direct Gemini chat/streaming. See the [TEST_REPORT.md](./TEST_REPORT.md) for the distinction between historical and current evidence.

## Remaining release gates

- Re-run live Gemini integration tests after the daily quota resets; tests require `RUN_LIVE_GEMINI_TESTS=true`.
- Test Auth/Firestore with a Firebase project and emulator, then verify production authorized domains.
- Deploy to a Vercel preview and test all routes, the 3 MB transfer boundary, timeout/cancellation, and browser behavior.
- Complete desktop/tablet/mobile interaction and browser console/network testing.
- Validate OCR on representative scanned PDFs.
- Existing PDFs indexed by the former parser need re-upload to regenerate trustworthy page metadata; source binaries are not stored for reprocessing.
- External OAuth connectors are not implemented.

No GitHub push or Vercel deployment was performed.
