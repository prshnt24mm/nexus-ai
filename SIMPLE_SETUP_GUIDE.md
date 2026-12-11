# NEXUS AI — Simple Setup Guide (Beginner Friendly)

Follow these steps to run **NEXUS AI** on your computer in VS Code. Firebase is optional. Gemini API quotas and terms depend on your Google AI Studio account.

---

## Step 1: Install Required Free Tools

1. **Node.js (22.13 or newer)** — Download and install the LTS version from https://nodejs.org
2. **VS Code** — Download from https://code.visualstudio.com
3. **Git** — Download from https://git-scm.com

---

## Step 2: Open the Project in VS Code

1. Unzip `nexus-ai-final.zip` into a folder (for example: `Desktop/nexus-ai`).
2. Open **VS Code**.
3. Click **File → Open Folder...** and select the unzipped `nexus-ai` folder.
4. Open the VS Code terminal: press `` Ctrl + ` `` (or click **Terminal → New Terminal**).

---

## Step 3: Install Packages & Create `.env`

Run these two commands one by one in the VS Code terminal:

```bash
npm install
npm run setup
```

`npm run setup` checks your tools and automatically creates a `.env` file from `.env.example`.

---

## Step 4: Add Your Gemini API Key

1. Open https://aistudio.google.com/apikey in your browser.
2. Sign in with your Google account and click **Create API key**.
3. Open `.env` in VS Code and paste your Google AI Studio key after `GEMINI_API_KEY=`:

```env
GEMINI_API_KEY="paste-your-gemini-api-key-here"
```

> **Security Tip:** Never share your `.env` file or commit it to GitHub. `.gitignore` already protects it.

---

## Step 5 (Optional): Set Up Free Firebase (Auth + Firestore)

> **Guest mode works immediately without Firebase!** Skip directly to **Step 6** if you want to run NEXUS AI locally right away. Configure Firebase only when you want optional Sign-In and cross-device cloud sync.

You do **NOT** need a credit card or Firebase Blaze plan. Do **NOT** enable Cloud Functions or Storage.

1. Go to https://console.firebase.google.com and click **Create a project**.
2. Name it (for example: `nexus-ai`) and finish creation on the **Spark (Free)** plan.
3. **Enable Authentication:**
   - In the left menu, click **Build → Authentication → Get started**.
   - Click **Email/Password** → turn **Enable** ON → **Save**.
   - Click **Google** → turn **Enable** ON → choose your support email → **Save**.
4. **Enable Firestore Database:**
   - In the left menu, click **Build → Firestore Database → Create database**.
   - Choose a nearby location and select **Start in production mode** → **Create**.
5. **Apply Security Rules:**
   - Open the **Rules** tab inside Firestore Database.
   - Copy the entire contents of `firestore.rules` from VS Code, paste it into the Firebase Console Rules editor, and click **Publish**.
   - *(Optional via CLI)*: You can also run `npx firebase-tools login`, `npx firebase-tools use --add`, and `npm run firebase:deploy`.
6. **Copy Your Web App Config:**
   - Click the gear icon next to **Project Overview → Project settings**.
   - Scroll down to **Your apps**, click the **Web (`</>`)** icon, register an app named `nexus-web`, and copy the values inside `firebaseConfig`.
   - Paste them into `.env` (see `ENV_VARIABLES.md` for the exact mapping).

---

## Step 6: Start NEXUS AI Locally

In the VS Code terminal, run:

```bash
npm run dev
```

Open your browser and visit:

**http://localhost:3000**

1. Start immediately in **Guest Mode** (or optionally click **Sign In** if you configured Firebase).
2. Open the **Documents** tab and upload a searchable PDF up to 25 MiB, or a DOCX, TXT, MD, or CSV file up to 3 MiB. Scanned PDFs use OCR and must be 3 MiB or smaller.
3. Ask questions in **AI Chat** and see grounded answers with `[1]` citations!

---

## Helpful Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Starts both the React frontend and `/api/*` backend at http://localhost:3000 |
| `npm test` | Runs the automated unit, RAG, API, and security tests; live Gemini tests require explicit opt-in |
| `npm run lint` | Checks frontend TypeScript types |
| `npm run build:api` | Checks Vercel Serverless backend TypeScript types |
| `npm run build` | Builds the production frontend bundle into `dist/` |
| `npm run build:zip` | Creates a clean `nexus-ai-final.zip` archive |

When you are ready to publish online for free, follow **`DEPLOYMENT_GUIDE.md`**.
