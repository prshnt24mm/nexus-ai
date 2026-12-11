import fs from "fs";
import path from "path";
import { describe, expect, it, vi } from "vitest";
import { GoogleGenAI } from "@google/genai";
import {
  authenticateRequestHeader,
  checkRateLimit,
  resolveFirebaseProjectId,
  verifyFirebaseIdToken,
} from "../api/_lib/auth";
import type { ApiRequest, ApiResponse } from "../api/_lib/http";
import healthHandler from "../api/health";
import extractDocumentHandler from "../api/extract-document";
import embedHandler from "../api/embed";
import ragGenerateHandler from "../api/rag/generate";
import ragStreamHandler from "../api/rag/stream";
import studyGenerateHandler from "../api/study/generate";
import {
  generateContentWithRetry,
  isGeminiRateLimitError,
} from "../api/_lib/gemini";
import { redactSecrets, sanitizeApiError } from "../api/_lib/logger";
import { getExportManifest, isSafeToExport } from "../server/zipExport";

function encodeBase64Url(obj: object): string {
  return Buffer.from(JSON.stringify(obj), "utf8")
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function createMockResponse() {
  const headers: Record<string, string> = {};
  let body = "";
  const rawRes = {
    statusCode: 200,
    setHeader(name: string, value: string | number | readonly string[]) {
      headers[name.toLowerCase()] = Array.isArray(value) ? value.join(", ") : String(value);
      return rawRes;
    },
    end(chunk?: string | Buffer) {
      if (chunk) body += chunk.toString();
      return rawRes;
    },
  };
  return {
    res: rawRes as unknown as ApiResponse,
    headers,
    getJson: () => (body ? JSON.parse(body) : null),
  };
}

function createMockRequest(method: string, headers: Record<string, string> = {}): ApiRequest {
  return {
    method,
    headers,
  } as unknown as ApiRequest;
}

describe("Free-Tier Vercel + Firebase Architecture Compliance", () => {
  const root = process.cwd();

  it("allows Firebase-free guest startup with no Firebase environment variables", () => {
    const prevProject = process.env.FIREBASE_PROJECT_ID;
    const prevViteProject = process.env.VITE_FIREBASE_PROJECT_ID;
    delete process.env.FIREBASE_PROJECT_ID;
    delete process.env.VITE_FIREBASE_PROJECT_ID;
    try {
      expect(resolveFirebaseProjectId()).toBe("");
    } finally {
      if (prevProject !== undefined) process.env.FIREBASE_PROJECT_ID = prevProject;
      if (prevViteProject !== undefined) process.env.VITE_FIREBASE_PROJECT_ID = prevViteProject;
    }
  });

  it("removes paid Firebase Cloud Functions and Firebase Storage artifacts", () => {
    expect(fs.existsSync(path.join(root, "functions"))).toBe(false);
    expect(fs.existsSync(path.join(root, "storage.rules"))).toBe(false);

    const firebaseJson = JSON.parse(fs.readFileSync(path.join(root, "firebase.json"), "utf8"));
    expect(firebaseJson.functions).toBeUndefined();
    expect(firebaseJson.storage).toBeUndefined();
    expect(firebaseJson.firestore?.rules).toBe("firestore.rules");
    expect(firebaseJson.firestore?.indexes).toBe("firestore.indexes.json");
  });

  it("configures vercel.json with serverless functions, SPA rewrite, and security headers", () => {
    const vercelJson = JSON.parse(fs.readFileSync(path.join(root, "vercel.json"), "utf8"));
    expect(vercelJson.functions?.["api/**/*.ts"]?.maxDuration).toBeGreaterThanOrEqual(30);
    expect(Array.isArray(vercelJson.rewrites)).toBe(true);
    expect(vercelJson.rewrites[0].destination).toBe("/index.html");
    expect(Array.isArray(vercelJson.headers)).toBe(true);
  });

  it("never imports firebase/storage anywhere in src/", () => {
    const srcFiles: string[] = [];
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (entry.name.endsWith(".ts") || entry.name.endsWith(".tsx")) srcFiles.push(full);
      }
    };
    walk(path.join(root, "src"));
    for (const file of srcFiles) {
      const content = fs.readFileSync(file, "utf8");
      expect(content).not.toContain("firebase/storage");
    }
  });
});

describe("Firebase Authentication JWT Verification & Rate Limiting", () => {
  it("rejects missing or non-Bearer Authorization headers", async () => {
    await expect(authenticateRequestHeader(undefined)).rejects.toThrow(/Authentication required/i);
    await expect(authenticateRequestHeader("Basic abc123")).rejects.toThrow(/Authentication required/i);
    await expect(authenticateRequestHeader("Bearer   ")).rejects.toThrow(/Missing Firebase/i);
  });

  it("rejects malformed JWTs, non-RS256 algorithms, expired tokens, and mismatched project audience", async () => {
    await expect(verifyFirebaseIdToken("not-a-jwt")).rejects.toThrow(/Malformed/i);

    const hs256Token = `${encodeBase64Url({ alg: "HS256", kid: "k1" })}.${encodeBase64Url({
      sub: "u1",
      exp: Math.floor(Date.now() / 1000) + 3600,
      iat: Math.floor(Date.now() / 1000) - 10,
      aud: "demo-project",
      iss: "https://securetoken.google.com/demo-project",
    })}.sig`;
    await expect(verifyFirebaseIdToken(hs256Token, "demo-project")).rejects.toThrow(/Unsupported JWT/i);

    const expiredToken = `${encodeBase64Url({ alg: "RS256", kid: "k1" })}.${encodeBase64Url({
      sub: "u1",
      exp: Math.floor(Date.now() / 1000) - 60,
      iat: Math.floor(Date.now() / 1000) - 120,
      aud: "demo-project",
      iss: "https://securetoken.google.com/demo-project",
    })}.sig`;
    await expect(verifyFirebaseIdToken(expiredToken, "demo-project")).rejects.toThrow(/expired/i);

    const wrongAudToken = `${encodeBase64Url({ alg: "RS256", kid: "k1" })}.${encodeBase64Url({
      sub: "u1",
      exp: Math.floor(Date.now() / 1000) + 3600,
      iat: Math.floor(Date.now() / 1000) - 10,
      aud: "other-project",
      iss: "https://securetoken.google.com/other-project",
    })}.sig`;
    await expect(verifyFirebaseIdToken(wrongAudToken, "demo-project")).rejects.toThrow(/audience/i);
  });

  it("enforces per-user sliding window rate limits", () => {
    const key = `test-rate-limit-${Date.now()}`;
    let lastResult = { allowed: true, retryAfterSec: 0 };
    for (let i = 0; i < 90; i++) {
      lastResult = checkRateLimit(key);
      expect(lastResult.allowed).toBe(true);
    }
    const blocked = checkRateLimit(key);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSec).toBeGreaterThanOrEqual(1);
  });
});

describe("Vercel Serverless API Route Security & Contracts", () => {
  it("GET /api/health returns 200 status JSON with security headers", () => {
    const mock = createMockResponse();
    healthHandler(createMockRequest("GET"), mock.res);
    expect(mock.res.statusCode).toBe(200);
    expect(mock.headers["x-content-type-options"]).toBe("nosniff");
    expect(mock.headers["cache-control"]).toBe("no-store");
    const json = mock.getJson();
    expect(json.status).toBe("ok");
    expect(json.provider).toBe("gemini");
    expect(json.maxUploadMb).toBe(3);
    const hasFirebaseProject = Boolean(
      process.env.FIREBASE_PROJECT_ID || process.env.VITE_FIREBASE_PROJECT_ID
    );
    expect(json.vectorStore).toBe(
      hasFirebaseProject ? "firestore-and-local-cosine" : "local-cosine"
    );
    expect(typeof json.generationModel).toBe("string");
    expect(typeof json.embeddingModel).toBe("string");
    expect(json).not.toHaveProperty("openAiConfigured");
    expect(json).not.toHaveProperty("openAiFallbackEnabled");
    expect(json).not.toHaveProperty("openAiModel");
  });

  it("keeps .env.example limited to blank variable assignments", () => {
    const example = fs.readFileSync(path.join(process.cwd(), ".env.example"), "utf8");
    expect(example).toContain("GEMINI_API_KEY=");
    expect(example).not.toMatch(/OPENAI_/);
    expect(example.split(/\r?\n/).filter(Boolean).every((line) => /^[A-Z0-9_]+=$/.test(line))).toBe(
      true
    );
    expect(fs.readFileSync(path.join(process.cwd(), ".gitignore"), "utf8")).toMatch(/\.env\.\*/);
  });

  it("rejects wrong HTTP methods with 405 across all API routes", async () => {
    const healthMock = createMockResponse();
    healthHandler(createMockRequest("POST"), healthMock.res);
    expect(healthMock.res.statusCode).toBe(405);

    const protectedHandlers = [
      extractDocumentHandler,
      embedHandler,
      ragGenerateHandler,
      ragStreamHandler,
      studyGenerateHandler,
    ];
    for (const fn of protectedHandlers) {
      const m = createMockResponse();
      await fn(createMockRequest("GET"), m.res);
      expect(m.res.statusCode).toBe(405);
    }
  });

  it("blocks invalid or forged Bearer tokens with 401 on every AI & RAG route", async () => {
    const protectedHandlers = [
      extractDocumentHandler,
      embedHandler,
      ragGenerateHandler,
      ragStreamHandler,
      studyGenerateHandler,
    ];
    for (const fn of protectedHandlers) {
      const m = createMockResponse();
      await fn(
        createMockRequest("POST", { authorization: "Bearer forged.invalid.token" }),
        m.res
      );
      expect(m.res.statusCode).toBe(401);
      expect(typeof m.getJson().error).toBe("string");
    }
  });

  it("allows guest mode (no Authorization header) and enforces strict 400 payload validation", async () => {
    const mockReqWithBody = (body: unknown): ApiRequest =>
      ({
        method: "POST",
        headers: {},
        body,
        socket: { remoteAddress: "127.0.0.1" },
      }) as unknown as ApiRequest;

    const m1 = createMockResponse();
    await extractDocumentHandler(mockReqWithBody({ fileName: "", fileType: "EXE" }), m1.res);
    expect(m1.res.statusCode).toBe(400);

    const m2 = createMockResponse();
    await embedHandler(mockReqWithBody({ texts: [] }), m2.res);
    expect(m2.res.statusCode).toBe(400);

    const m3 = createMockResponse();
    await ragGenerateHandler(mockReqWithBody({ question: "" }), m3.res);
    expect(m3.res.statusCode).toBe(400);

    const m4 = createMockResponse();
    await studyGenerateHandler(mockReqWithBody({ passages: [] }), m4.res);
    expect(m4.res.statusCode).toBe(400);
  });

  it("rejects mismatched upload extensions and malformed study passages", async () => {
    const guestRequest = (body: unknown): ApiRequest =>
      ({
        method: "POST",
        headers: {},
        body,
        socket: { remoteAddress: "127.0.0.1" },
      }) as unknown as ApiRequest;

    const extensionMock = createMockResponse();
    await extractDocumentHandler(
      guestRequest({
        fileName: "notes.pdf",
        fileType: "TXT",
        rawText: "This text declares TXT inside a PDF filename.",
      }),
      extensionMock.res
    );
    expect(extensionMock.res.statusCode).toBe(400);
    expect(extensionMock.getJson().error).toMatch(/does not match/i);

    const malformedStudyMock = createMockResponse();
    await studyGenerateHandler(
      guestRequest({
        passages: [{ documentName: "notes.pdf", pageNumber: "1", text: "Malformed page number" }],
        count: 3,
      }),
      malformedStudyMock.res
    );
    expect(malformedStudyMock.res.statusCode).toBe(400);
  });

  it("never exposes developer RAG debug trace to ordinary guest users in production", async () => {
    const prevEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";
    try {
      const m = createMockResponse();
      await ragGenerateHandler(
        {
          method: "POST",
          headers: { "x-nexus-dev-debug": "1" },
          body: {
            question: "What does RAG stand for?",
            hits: [],
            availableDocNames: ["RAG-Test.txt"],
            includeDebug: true,
          },
          socket: { remoteAddress: "127.0.0.1" },
        } as unknown as ApiRequest,
        m.res
      );
      expect(m.res.statusCode).toBe(200);
      const json = m.getJson();
      expect(json.debug).toBeUndefined();
    } finally {
      process.env.NODE_ENV = prevEnv;
    }
  });

  it("redacts API keys and reports provider quota errors without long retries", async () => {
    const fakeKey = "AIzaSyD1234567890abcdefghijklmnopqrs";
    const fakeJwt = "eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.signaturepart123456";
    const redacted = redactSecrets(`Failed with key ${fakeKey} and Bearer ${fakeJwt}`);
    expect(redacted).not.toContain(fakeKey);
    expect(redacted).not.toContain(fakeJwt);
    expect(redacted).toContain("[REDACTED");

    const invalidKeyErr = sanitizeApiError(
      new Error(`API_KEY_INVALID for key ${fakeKey}`),
      "Fallback error"
    );
    expect(invalidKeyErr.statusCode).toBe(503);
    expect(invalidKeyErr.message).toMatch(/Gemini API key/i);
    expect(invalidKeyErr.message).not.toContain(fakeKey);

    const quotaErr = sanitizeApiError(new Error("429 RESOURCE_EXHAUSTED quota exceeded"), "Fallback");
    expect(quotaErr.statusCode).toBe(429);
    expect(quotaErr.message).toMatch(/quota or rate limit/i);

    const dailyQuotaErr = sanitizeApiError(
      new Error('429 RESOURCE_EXHAUSTED: GenerateRequestsPerDayPerProjectPerModel-FreeTier'),
      "Fallback"
    );
    expect(dailyQuotaErr.message).toMatch(/daily quota/i);
    expect(dailyQuotaErr.message).toMatch(/will not restore it/i);

    const retryable429 = sanitizeApiError(
      new Error('got status: 429. {"message":"Please retry in 2.4s"}'),
      "Fallback"
    );
    expect(retryable429.message).toMatch(/about 3 seconds/i);
    expect(isGeminiRateLimitError(Object.assign(new Error("provider quota"), { status: 429 }))).toBe(true);
    expect(isGeminiRateLimitError(new Error("503 UNAVAILABLE"))).toBe(false);

    const ai = new GoogleGenAI({ apiKey: "test-key-not-used" });
    const provider429 = Object.assign(new Error("quota exceeded"), { status: 429 });
    const generateSpy = vi.spyOn(ai.models, "generateContent").mockRejectedValue(provider429);
    const startedAt = Date.now();
    try {
      await expect(generateContentWithRetry(ai, { contents: "test prompt" })).rejects.toBe(provider429);
      expect(Date.now() - startedAt).toBeLessThan(5_000);
      expect(generateSpy.mock.calls.length).toBeLessThanOrEqual(3);
    } finally {
      generateSpy.mockRestore();
    }

    const timeoutErr = sanitizeApiError(new Error("Request timed out after 30s"), "Fallback");
    expect(timeoutErr.statusCode).toBe(504);
    expect(timeoutErr.message).toMatch(/timed out/i);
  });
});

describe("Database Indexes & ZIP Export Secret Hygiene", () => {
  it("includes valid Firestore composite index definitions", () => {
    const indexes = JSON.parse(
      fs.readFileSync(path.join(process.cwd(), "firestore.indexes.json"), "utf8")
    );
    expect(Array.isArray(indexes.indexes)).toBe(true);
    expect(indexes.indexes.length).toBeGreaterThanOrEqual(1);
  });

  it("excludes secrets, node_modules, zip archives, and AI Studio internal configs from ZIP export", () => {
    expect(isSafeToExport(".env")).toBe(false);
    expect(isSafeToExport(".env.local")).toBe(false);
    expect(isSafeToExport("firebase-applet-config.json")).toBe(false);
    expect(isSafeToExport("nexus-ai-final.zip")).toBe(false);
    expect(isSafeToExport("bun.lock")).toBe(false);
    expect(isSafeToExport("public/assets/aistudio/temp.html")).toBe(false);

    expect(isSafeToExport(".env.example")).toBe(true);
    expect(isSafeToExport("api/health.ts")).toBe(true);
    expect(isSafeToExport("vercel.json")).toBe(true);
    expect(isSafeToExport("firestore.rules")).toBe(true);

    const manifest = getExportManifest();
    expect(manifest.fileCount).toBeGreaterThan(20);
    const paths = manifest.files.map((f) => f.path);
    expect(paths.some((p) => p.endsWith("/.env"))).toBe(false);
    expect(paths.some((p) => p.includes("node_modules"))).toBe(false);
    expect(paths.some((p) => p.includes("firebase-applet-config.json"))).toBe(false);
    expect(paths.some((p) => p.endsWith("api/health.ts"))).toBe(true);
    expect(paths.some((p) => p.endsWith("vercel.json"))).toBe(true);
    expect(paths.some((p) => p.endsWith("firestore.rules"))).toBe(true);
  });
});
