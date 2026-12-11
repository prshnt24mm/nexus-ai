import type { ApiRequest, ApiResponse } from "./_lib/http.js";
import { sendJson, setSecurityHeaders } from "./_lib/http.js";
import {
  EMBEDDING_MODEL,
  GENERATION_MODEL,
  isGeminiConfigured,
  MAX_UPLOAD_BYTES,
} from "./_lib/gemini.js";
import { resolveFirebaseProjectId } from "./_lib/auth.js";

export default function handler(req: ApiRequest, res: ApiResponse): void {
  setSecurityHeaders(res);
  if (req.method === "OPTIONS") {
    res.statusCode = 204;
    res.end();
    return;
  }
  if (req.method !== "GET") {
    sendJson(res, 405, { error: "Method not allowed. Use GET." });
    return;
  }

  sendJson(res, 200, {
    status: "ok",
    runtime: process.env.VERCEL ? "vercel-serverless" : "local-dev-server",
    provider: "gemini",
    geminiConfigured: isGeminiConfigured(),
    firebaseProjectConfigured: Boolean(resolveFirebaseProjectId()),
    firebaseStorageEnabled: false,
    streamingEnabled: true,
    vectorStore: resolveFirebaseProjectId()
      ? "firestore-and-local-cosine"
      : "local-cosine",
    qdrantConfigured: false,
    supportedFormats: ["PDF", "DOCX", "TXT", "MD", "CSV"],
    maxUploadMb: MAX_UPLOAD_BYTES / (1024 * 1024),
    generationModel: GENERATION_MODEL,
    embeddingModel: EMBEDDING_MODEL,
    timestamp: new Date().toISOString(),
  });
}
