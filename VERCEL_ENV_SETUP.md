# Vercel Environment Setup — NEXUS AI

## Status

| Item | Status | Notes |
|---|---|---|
| Vercel-compatible API configuration | PASS | Existing `/api/**/*.ts` functions remain configured with a 60-second maximum duration. |
| Deterministic Vercel dependency installation | PASS | `vercel.json` now uses `npm ci`, selecting the maintained `package-lock.json` instead of the stale, pre-existing `bun.lock`; local `npm ci` passed. |
| Environment-variable names and scopes documented | PASS | `.env.example` contains blank assignments only; full descriptions are in `ENV_VARIABLES.md`. |
| Server-side provider secrets | PASS | Only Gemini is used for AI requests; its key has no `VITE_` prefix. |
| Vercel deployment or live environment validation | BLOCKED | No Vercel CLI, project link, deployment credentials, or production URL is available in this workspace. |

The local health endpoint reports the Gemini-only provider configuration. Local checks do not verify Vercel settings or free-tier quota availability.

## Add variables in Vercel

In the Vercel project, open **Settings → Environment Variables**. Add server-only provider credentials to the intended Development, Preview, and Production environments:

| Variable | Requirement / default |
|---|---|
| `GEMINI_API_KEY` | Required for Gemini chat, RAG, embedding, and OCR. Keep server-side. |
| `GEMINI_MODEL` | Optional; code default is `gemini-3.5-flash-lite`. |
| `FIREBASE_PROJECT_ID` | Optional; required only for the existing Firebase token-verification/cloud setup. |

Firebase browser configuration variables (`VITE_FIREBASE_*`) remain optional and retain their existing purpose. Never place `GEMINI_API_KEY` or debug keys in a `VITE_` variable. The checked-in `.env.example` contains names with blank values; do not copy credentials into it.

Configure `GEMINI_API_KEY` in Vercel for Development, Preview, and Production as needed. OpenAI calls are removed from the runtime and no OpenAI variables or credits are required. After changing environment variables, redeploy so the deployment receives the updated values.

## Verify after an approved deployment

1. Check `GET /api/health`. It reports `provider: "gemini"`, `geminiConfigured`, model names, and runtime status; it never returns API key values.
2. Verify guest-mode and Firebase-authenticated API requests separately if both are enabled.
3. Configure and monitor Gemini quota in Google AI Studio. NEXUS AI returns a clear quota error and does not send requests to a secondary provider.

**No Vercel deployment was run. The project is not linked in this workspace and deployment credentials are unavailable; do not guess the target or create a duplicate project.**
