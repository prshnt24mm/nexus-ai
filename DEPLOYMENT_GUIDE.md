# NEXUS AI — Vercel Deployment Guide

This guide describes deployment by the project owner. No GitHub push or Vercel deployment has been performed as part of this audit.

The React frontend and `/api/*` backend routes deploy to Vercel in one project. Firebase is optional; guest mode does not require Firebase Auth, Firestore, Cloud Functions, or Storage.

---

## Before You Start

Make sure you have:
- A free **GitHub** account (https://github.com)
- A free **Vercel** account (https://vercel.com — sign in with GitHub)
- Your **Gemini API key** (from https://aistudio.google.com/apikey)
- Optional: a Firebase project if you want Auth and Firestore synchronization
- Node.js 22.13 or newer for local builds

---

## Step 1: Verify the Build Locally

In VS Code terminal, run:

```bash
npm run lint
npm run build:api
npm test
npm run build
```

The default test suite does not call Gemini. Live provider integration tests require `RUN_LIVE_GEMINI_TESTS=true` and consume Gemini quota. Check [TEST_REPORT.md](./TEST_REPORT.md) for the latest executed results.

---

## Step 2: Push Your Project to GitHub

1. Go to https://github.com/new and create a new repository (e.g., `nexus-ai`).
2. Leave "Add a README" unchecked so the repository is empty.
3. In your VS Code terminal, run:

```bash
git init
git add .
git commit -m "Initial NEXUS AI deployment"
git branch -M main
git remote add origin https://github.com/YOUR_USERNAME/nexus-ai.git
git push -u origin main
```

> **Safety Check:** `.env` and `.env.*` are ignored by `.gitignore` (except `.env.example`). Keep `GEMINI_API_KEY` server-side; never add a `VITE_` prefix.

---

## Step 3: Configure the Existing Vercel Project

1. Open the existing NEXUS AI project in Vercel. Do not import it again as a duplicate project.
2. Verify these project settings:
   - **Framework Preset:** `Vite`
   - **Build Command:** `npm run build`
   - **Output Directory:** `dist`
   - **Node.js Version:** 22.x (22.13 or newer)
3. Expand **Environment Variables** and add:
   - `GEMINI_API_KEY` *(server-only Gemini secret; no OpenAI key or fallback setting is used)*
   - Optional `GEMINI_MODEL` and `GEMINI_EMBEDDING_MODEL` as described in [ENV_VARIABLES.md](./ENV_VARIABLES.md).
   - Optional Firebase variables only if you want authentication and cloud synchronization.
4. Configure and monitor Gemini quota in Google AI Studio; NEXUS AI does not switch to a paid secondary provider.
5. After reviewing the existing configuration, redeploy the existing project. Do not overwrite production variables without approval.
6. Verify the existing project URL; do not create or use a duplicate deployment.

---

## Step 4: Optional — Configure Firebase Auth

Only do this if enabling Firebase Auth. Guest mode works without these settings.

1. Open https://console.firebase.google.com → select your project.
2. Go to **Build → Authentication → Settings → Authorized domains**.
3. Click **Add domain**.
4. Paste your Vercel hostname (without `https://`, e.g., `nexus-ai-yourname.vercel.app`) and click **Add**.

---

## Step 5: Verify Your Live Deployment

1. Open `https://YOUR-APP.vercel.app/api/health` in your browser. The response should show `"status": "ok"` and `"geminiConfigured": true`. `firebaseProjectConfigured` should be `false` unless the optional Firebase server variable is configured.
2. Open the dashboard in guest mode.
3. Upload a searchable PDF up to 25 MiB (or another supported file up to 3 MiB) and test AI chat with its content.

---

## Free-Tier Notes & Limits

- **Vercel request limit**: Searchable PDFs are extracted in the browser and do not send the original PDF to the API. Scanned PDF OCR and other binary uploads still use base64 JSON and are limited to 3 MiB per file to leave room under Vercel's request-body limit.
- **Function duration**: `vercel.json` sets a maximum function duration of 60 seconds. Scanned PDFs may require Gemini OCR and can take longer or be quota-limited.
- **Firebase**: Auth and Firestore are optional and have separate provider quotas and terms. Their production sync paths were not verified in this audit.
- **Zero Service Account Keys Needed**: `/api/_lib/auth.ts` verifies Firebase ID tokens cryptographically using Google's public RS256 certificates, so you never have to manage Firebase Admin private keys on Vercel.
