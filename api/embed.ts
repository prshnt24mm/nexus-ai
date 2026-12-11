import type { ApiRequest, ApiResponse } from "./_lib/http.js";
import {
  readJsonBody,
  requireAuthenticatedUser,
  sendJson,
  setSecurityHeaders,
} from "./_lib/http.js";
import { ClientInputError, embedTexts } from "./_lib/gemini.js";
import { logApiEvent, sanitizeApiError } from "./_lib/logger.js";

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
  const startedAt = Date.now();
  setSecurityHeaders(res);
  if (req.method === "OPTIONS") {
    res.statusCode = 204;
    res.end();
    return;
  }
  if (req.method !== "POST") {
    sendJson(res, 405, { error: "Method not allowed. Use POST." });
    return;
  }

  const user = await requireAuthenticatedUser(req, res);
  if (!user) return;

  try {
    const body = await readJsonBody<{ texts?: unknown }>(req);
    if (!Array.isArray(body.texts) || body.texts.length === 0) {
      sendJson(res, 400, { error: "texts must be a non-empty array of strings." });
      return;
    }
    if (body.texts.length > 120) {
      sendJson(res, 400, { error: "Maximum 120 text chunks per embedding request." });
      return;
    }

    const result = await embedTexts(body.texts.map((t) => String(t ?? "")));
    logApiEvent("info", "api.embed.ok", {
      route: "/api/embed",
      uid: user.uid,
      count: body.texts.length,
      dimensions: result.dimensions,
      cacheHits: result.cacheHits,
      durationMs: Date.now() - startedAt,
    });
    sendJson(res, 200, result);
  } catch (err) {
    if (err instanceof ClientInputError) {
      sendJson(res, err.statusCode, { error: err.message });
      return;
    }
    const safe = sanitizeApiError(err, "Embedding generation failed. Please try again.");
    logApiEvent("error", "api.embed.error", {
      route: "/api/embed",
      uid: user.uid,
      statusCode: safe.statusCode,
      durationMs: Date.now() - startedAt,
      reason: err instanceof Error ? err.message : String(err),
    });
    sendJson(res, safe.statusCode, { error: safe.message });
  }
}
