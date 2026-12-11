#!/usr/bin/env node
/**
 * Cross-platform setup helper for NEXUS AI (Windows PowerShell, macOS, Linux).
 * Architecture: Vercel Hobby (Frontend + Serverless /api/*) + Firebase Free Tier (Auth + Firestore).
 * Run with: npm run setup
 */
import fs from "fs";
import path from "path";
import { execSync } from "child_process";

const root = process.cwd();

function checkTool(cmd, label) {
  try {
    const out = execSync(cmd, { stdio: ["ignore", "pipe", "ignore"] })
      .toString()
      .trim();
    console.log(`  [OK] ${label}: ${out}`);
    return true;
  } catch {
    console.log(`  [OPTIONAL/MISSING] ${label}`);
    return false;
  }
}

console.log("\n=== NEXUS AI · Free-Tier Setup Check (Vercel + Firebase Spark) ===\n");

checkTool("node -v", "Node.js (v20+ required)");
checkTool("npm -v", "npm");
checkTool("git --version", "Git");
checkTool("firebase --version", "Firebase CLI (optional: npm i -g firebase-tools)");
checkTool("vercel --version", "Vercel CLI (optional: npm i -g vercel)");

const envPath = path.join(root, ".env");
const envExamplePath = path.join(root, ".env.example");

if (!fs.existsSync(envPath) && fs.existsSync(envExamplePath)) {
  fs.copyFileSync(envExamplePath, envPath);
  console.log("\n  [CREATED] .env copied from .env.example — fill in your keys before running.");
} else if (fs.existsSync(envPath)) {
  console.log("\n  [OK] .env file already exists.");
} else {
  console.log("\n  [WARN] .env.example not found.");
}

console.log(`
Next steps (100% Free Tier — no Firebase Cloud Functions or Storage required):
  1. Open .env and fill in:
       - GEMINI_API_KEY (from https://aistudio.google.com/apikey)
       - FIREBASE_PROJECT_ID and VITE_FIREBASE_* (from Firebase Console -> Project Settings -> Web App)
  2. Start the local full-stack app (Frontend + Vercel API routes):
       npm run dev
  3. Open http://localhost:3000 in your browser.
  4. Read SIMPLE_SETUP_GUIDE.md for beginner setup instructions.
  5. Read DEPLOYMENT_GUIDE.md to deploy on Vercel Hobby for free.
`);
