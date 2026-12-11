# API Integration Report

## Current configuration

- Generation default: `gemini-3.5-flash-lite` (`GEMINI_MODEL` may override it).
- Embedding default: `gemini-embedding-001` (`GEMINI_EMBEDDING_MODEL` may override it).
- Gemini credentials are read on the server from `GEMINI_API_KEY`.
- Firebase Auth/Firestore are optional; guest requests are supported.
- Browser uploads are limited to 3 MB to fit the Vercel request-body cap after base64 encoding.

## Current audit results

| Workflow | Status |
|---|---|
| API TypeScript check (`npm run build:api`) | PASS |
| API and application unit/security tests | PASS as part of Vitest suite |
| Gemini answer/stream integration repeat | BLOCKED by HTTP 429 daily free-tier quota |
| Firebase Auth/Firestore production sync | NOT EXECUTED |
| Hosted Vercel route and upload testing | NOT EXECUTED |

Earlier audit runs recorded successful live embedding, RAG, SSE, study generation, and guest browser workflows. Those provider/browser checks were not repeated after the latest PDF extraction and upload-limit changes; they are historical evidence, not current acceptance.

Live provider tests are opt-in to avoid exhausting quota on ordinary test runs:

```text
RUN_LIVE_GEMINI_TESTS=true
```

Set that environment variable only when intentionally running the Gemini integration tests. See [TEST_REPORT.md](./TEST_REPORT.md) for executed versus blocked checks.
