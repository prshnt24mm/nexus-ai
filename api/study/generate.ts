import type { ApiRequest, ApiResponse } from "../_lib/http.js";
import {
  readJsonBody,
  requireAuthenticatedUser,
  sendJson,
  setSecurityHeaders,
} from "../_lib/http.js";
import { generateStudyCards } from "../_lib/gemini.js";
import { logApiEvent, sanitizeApiError } from "../_lib/logger.js";

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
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

  const startedAt = Date.now();
  try {
    const body = await readJsonBody<{
      passages?: unknown;
      count?: unknown;
    }>(req);

    if (!Array.isArray(body.passages) || body.passages.length === 0) {
      sendJson(res, 400, { error: "Provide at least one document passage." });
      return;
    }
    if (body.passages.length > 40) {
      sendJson(res, 400, { error: "Maximum 40 passages are allowed per study request." });
      return;
    }
    const invalidPassage = body.passages.find((passage) =>
      !passage ||
      typeof passage !== "object" ||
      typeof (passage as { documentName?: unknown }).documentName !== "string" ||
      typeof (passage as { pageNumber?: unknown }).pageNumber !== "number" ||
      typeof (passage as { text?: unknown }).text !== "string" ||
      !(passage as { text: string }).text.trim()
    );
    if (invalidPassage) {
      sendJson(res, 400, { error: "Each passage must include documentName, pageNumber, and non-empty text." });
      return;
    }

    const cards = await generateStudyCards({
      passages: body.passages as Array<{
        documentName: string;
        pageNumber: number;
        text: string;
      }>,
      count: typeof body.count === "number" ? body.count : 6,
    });

    logApiEvent("info", "study.generate.ok", {
      route: "/api/study/generate",
      durationMs: Date.now() - startedAt,
      uid: user.uid,
      cardCount: cards.length,
    });
    sendJson(res, 200, { cards });
  } catch (err) {
    const safe = sanitizeApiError(err, "Study deck generation failed.");
    logApiEvent("error", "study.generate.error", {
      route: "/api/study/generate",
      statusCode: safe.statusCode,
      durationMs: Date.now() - startedAt,
      uid: user.uid,
      message: safe.message,
    });
    sendJson(res, safe.statusCode, { error: safe.message });
  }
}
