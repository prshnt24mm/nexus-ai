import type { ApiRequest, ApiResponse } from "./_lib/http.js";
import {
  readJsonBody,
  requireAuthenticatedUser,
  sendJson,
  setSecurityHeaders,
} from "./_lib/http.js";
import { ClientInputError, extractDocumentText } from "./_lib/gemini.js";
import { logApiEvent, sanitizeApiError } from "./_lib/logger.js";

const ALLOWED_TYPES = new Set(["PDF", "DOCX", "TXT", "MD", "CSV"]);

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
    const body = await readJsonBody<{
      fileName?: unknown;
      fileType?: unknown;
      base64Data?: unknown;
      rawText?: unknown;
    }>(req);

    const fileName = typeof body.fileName === "string" ? body.fileName.trim() : "";
    const fileType = typeof body.fileType === "string" ? body.fileType.trim().toUpperCase() : "";

    if (!fileName || fileName.length > 260 || /[\x00-\x1f]|\.\.[/\\]/.test(fileName)) {
      sendJson(res, 400, { error: "A valid fileName (1–260 chars) is required." });
      return;
    }
    if (!ALLOWED_TYPES.has(fileType)) {
      sendJson(res, 400, {
        error: `Unsupported fileType "${fileType}". Supported: PDF, DOCX, TXT, MD, CSV.`,
      });
      return;
    }
    const extension = fileName.split(".").pop()?.toLowerCase() ?? "";
    const extensionForType: Record<string, string[]> = {
      PDF: ["pdf"],
      DOCX: ["docx"],
      TXT: ["txt"],
      MD: ["md", "markdown"],
      CSV: ["csv"],
    };
    if (!extensionForType[fileType].includes(extension)) {
      sendJson(res, 400, {
        error: `fileName "${fileName}" does not match declared fileType ${fileType}.`,
      });
      return;
    }

    const extracted = await extractDocumentText({
      fileName,
      fileType: fileType as "PDF" | "DOCX" | "TXT" | "MD" | "CSV",
      base64Data: typeof body.base64Data === "string" ? body.base64Data : undefined,
      rawText: typeof body.rawText === "string" ? body.rawText : undefined,
    });

    logApiEvent("info", "api.extract.ok", {
      route: "/api/extract-document",
      uid: user.uid,
      fileType,
      charCount: extracted.text.length,
      pageCount: extracted.pageCount,
      durationMs: Date.now() - startedAt,
    });

    sendJson(res, 200, {
      text: extracted.text,
      charCount: extracted.text.length,
      pageCount: extracted.pageCount,
      uid: user.uid,
    });
  } catch (err) {
    if (err instanceof ClientInputError) {
      sendJson(res, err.statusCode, { error: err.message });
      return;
    }
    const safe = sanitizeApiError(err, "Document extraction failed. Please try again.");
    logApiEvent("error", "api.extract.error", {
      route: "/api/extract-document",
      uid: user.uid,
      statusCode: safe.statusCode,
      durationMs: Date.now() - startedAt,
      reason: err instanceof Error ? err.message : String(err),
    });
    sendJson(res, safe.statusCode, { error: safe.message });
  }
}
