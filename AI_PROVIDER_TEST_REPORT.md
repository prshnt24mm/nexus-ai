# NEXUS AI — Gemini-Only Provider Test Report

## Current provider configuration

Gemini is the only active text-generation provider. The OpenAI SDK, request path, fallback flags, health fields, and environment-variable entries have been removed. OpenAI credits and billing are not required. Generic request/stream interfaces remain server-side for future adapters.

## Automated provider and RAG coverage

| Scenario | Status | Method |
|---|---|---|
| Gemini answer generation | PASS | Mocked Gemini generator returns the configured model. |
| Gemini 429, 500, and 503 | PASS | Mocked failures propagate without a second provider call. |
| Invalid/auth errors and cancellation | PASS | Mocked 400/401/403 and aborted signal are not retried. |
| Legacy OpenAI environment flags | PASS | Setting old flags has no effect; the Gemini generator remains the only provider. |
| Quota/error messages | PASS | Mocked quota, daily-quota, key, permission, temporary outage, timeout, and network errors map to safe user-facing messages. |
| Retrieved context and citations | PASS | Gemini mock receives retrieved context; valid citations remain and invalid citation numbers are removed. |
| Streaming | PASS | Mocked Gemini deltas stream with citations; partial stream failures do not start a second provider. |
| OpenAI SDK/runtime removal | PASS | Runtime API source has no OpenAI references; `openai` is absent from dependencies and `.env.example`. |

## Quality checks

| Check | Status | Result |
|---|---|---|
| `npm test` | PASS | 77 passed, 11 skipped (88 total). |
| `npm run lint` | PASS | TypeScript check. |
| `npm run lint:rules` | PASS | Firestore security rules lint. |
| `npm run build:api` | PASS | Vercel API TypeScript check. |
| `npm run build` | PASS | Production build; Vite reports existing >500 kB chunk advisories. |

## Live tests and deployment

- **Direct Gemini chat:** PASS. A live guest chat sent through `/api/rag/stream` streamed “Namaste! How can I help you today?” using `gemini-3.5-flash-lite`.
- **Bundled-document RAG and SSE:** PASS. A live question about Unit 04 Clustering returned a grounded answer with citation `Unit-04-Clustering.pdf · p.1`.
- **Strict grounding:** An unrelated greeting-format prompt returned not-found without selecting Gemini. Its routing was corrected so greeting-led exact-response requests use direct chat unless they refer to documents; regression tests pass. The exact prompt was not sent live again.
- **Quota and costs:** The user confirmed free quota before these checks. Google billing usage was not independently inspected, so incurred cost cannot be confirmed.
- **OpenAI:** DISABLED; no OpenAI requests were made.
- **Vercel:** BLOCKED. CLI 69.0.0 is available through `npx`, but the CLI is unauthenticated and `.vercel/project.json` is missing. No deploy or production environment change was made.

The limited live successes verify the current configured generation/stream path and one bundled PDF citation only. They do not certify every model, upload, OCR, or production configuration.
