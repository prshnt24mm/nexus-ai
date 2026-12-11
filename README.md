# NEXUS AI — Production RAG Workspace

**NEXUS AI** is a full-stack Retrieval-Augmented Generation (RAG) workspace built with **React + TypeScript + Vite + Tailwind CSS**, **Vercel Serverless Functions (`/api/*`)**, optional Firebase Authentication/Firestore, and **Google Gemini as its only current AI provider**.

The complete core application runs in guest mode using browser LocalStorage. Firebase is optional and is not required to start, upload documents, generate Gemini embeddings, chat, stream answers, or generate study content. OpenAI SDK calls and credentials are not used or required. Provider interfaces remain server-side so another provider can be added later without exposing credentials.

It uses Vercel-compatible API routes and has no separate backend-service dependency. Firebase is optional; provider quotas, platform limits, and pricing are subject to the providers' current terms.

---

## Included Modules

1. **AI Chat** — Gemini handles generation and streaming. Guest chat persists in browser LocalStorage; authenticated users can use optional Firestore sync. Document questions use RAG citations.
2. **Documents** — Upload searchable PDFs up to 25 MiB and DOCX, TXT, MD, or CSV files up to 3 MiB; extract text, chunk and embed with Gemini; search, filter, delete, and re-index. Scanned PDFs use server OCR and are limited to 3 MiB.
3. **Knowledge Base** — Inspect indexed chunks, token counts, embedding dimensions, and semantic retrieval readiness.
4. **Research Lab** — Search and inspect ranked document passages.
5. **Study Assistant** — Generate grounded flashcards and multiple-choice quizzes directly from your uploaded documents.
6. **Collections** — Organize documents into topic-specific workspaces and scope RAG retrieval per collection.
7. **Sources & Citations** — Searchable directory of every cited excerpt and source document referenced across chats.
8. **Analytics** — Usage information derived from locally or remotely saved application data.
9. **Integrations** — OAuth connectors are not implemented; the interface labels them as unavailable.
10. **Team Workspace** — Manage local collaborator records or sync them through optional Firestore; this does not send email invitations.
11. **API & Developers** — Live endpoint catalog, health check status, and one-click project ZIP export.
12. **Automation** — Configure and run local workspace integrity checks.
13. **Settings** — Update profile display name, inspect auth status, manage retrieval parameters (Top-K, chunk size, strict citation mode), and sign out cleanly.

The visible UI is not a claim that external integrations or hosted Firebase sync have been tested. See [TEST_REPORT.md](./TEST_REPORT.md) for what was actually executed and what remains untested.

---

## Architecture

```text
nexus-ai/
├── api/                        # Vercel Serverless Functions (Node.js + TypeScript)
│   ├── _lib/
│   │   ├── auth.ts             # Optional Firebase ID Token RS256 verifier + process-local rate limiter
│   │   ├── aiProvider.ts       # Provider-neutral request/result types; runtime generation uses Gemini
│   │   ├── gemini.ts           # Server-side @google/genai RAG, embeddings, PDF/DOCX extraction
│   │   └── http.ts             # Security headers and size-limited JSON body parser
│   ├── health.ts               # GET  /api/health
│   ├── extract-document.ts     # POST /api/extract-document (authenticated)
│   ├── embed.ts                # POST /api/embed (authenticated)
│   ├── rag/generate.ts         # POST /api/rag/generate (authenticated)
│   └── study/generate.ts       # POST /api/study/generate (authenticated)
├── src/                        # React 19 + TypeScript + Tailwind CSS v4 frontend
│   ├── components/             # Workspace modal, modals, interactive visuals
│   ├── config/                 # Firebase Auth + Firestore initialization
│   ├── contexts/               # Optional AuthContext + guest/Firestore workspace state
│   ├── layouts/                # Navbar, Footer
│   ├── pages/                  # HomePage, OverviewPage
│   ├── services/               # apiClient.ts, firestoreService.ts
│   ├── types/                  # Shared TypeScript interfaces
│   └── utils/                  # Hybrid vector search, chunking, validation, catalog
├── server.ts                   # Local dev server (Vite + mounts exact /api/* handlers)
├── server/zipExport.ts         # Clean ZIP generator (excludes node_modules & secrets)
├── scripts/                    # setup.mjs and build-zip.ts
├── tests/                      # Vitest automated test suite
├── firebase.json               # Firestore rules, indexes, and local emulators
├── firestore.rules             # Per-user strict security rules
├── firestore.indexes.json      # Composite indexes
├── vercel.json                 # Vercel Serverless + SPA routing + security headers
├── .env.example                # Environment variable template (no secrets)
├── SIMPLE_SETUP_GUIDE.md       # Beginner step-by-step local setup
├── DEPLOYMENT_GUIDE.md         # Step-by-step GitHub + Vercel + Firebase deployment
├── ENV_VARIABLES.md            # Complete guide to every environment variable
└── TEST_REPORT.md              # Verified build, lint, security, and automated test results
```

---

## Quick Start Commands

Use Node.js 22.13 or newer. Firebase configuration is optional. Searchable PDFs are extracted in the browser, so their 25 MiB limit does not pass the PDF binary through Vercel. Scanned PDF OCR and other binary document uploads still use base64 JSON and are limited to 3 MiB per file.

```bash
# 1. Install dependencies
npm install

# 2. Check local tools and create .env from .env.example
npm run setup

# 3. Fill in .env (see ENV_VARIABLES.md), then run locally
npm run dev

# 4. Run checks & tests
npm run lint
npm run build:api
npm run lint:rules
npm test
npm run build
```

For step-by-step beginner instructions, open **`SIMPLE_SETUP_GUIDE.md`** first, then **`DEPLOYMENT_GUIDE.md`**.
