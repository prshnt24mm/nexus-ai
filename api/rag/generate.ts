import type { VerifiedFirebaseUser } from "../_lib/auth.js";
import type { ApiRequest, ApiResponse } from "../_lib/http.js";
import {
  readJsonBody,
  requireAuthenticatedUser,
  sendJson,
  setSecurityHeaders,
} from "../_lib/http.js";
import {
  generateGroundedAnswer,
  normalizeRagHitInput,
  type RagIntent,
} from "../_lib/gemini.js";
import { logApiEvent, sanitizeApiError } from "../_lib/logger.js";

const ALLOWED_INTENTS = new Set<RagIntent>([
  "factual",
  "explanation",
  "detailed_explanation",
  "summary",
  "comparison",
  "step_by_step",
  "formula_numerical",
  "multi_doc",
  "general_chat",
  "coding",
  "writing",
  "data_analysis",
  "study",
  "mcq",
  "ambiguous",
]);

function isDeveloperDebugAuthorized(req: ApiRequest, user: VerifiedFirebaseUser): boolean {
  const devHeader = req.headers?.["x-nexus-dev-debug"];
  const hasDevFlag = devHeader === "1" || (Array.isArray(devHeader) && devHeader[0] === "1");
  if (!hasDevFlag) return false;

  // In non-production dev server, explicit developer header enables debug trace
  if (process.env.NODE_ENV !== "production") {
    return true;
  }

  // In production, NEVER expose debug payloads to ordinary guest users.
  // Require either a verified developer email or a matching server-configured debug key.
  const devKey = (process.env.NEXUS_DEV_DEBUG_KEY || "").trim();
  const reqKey = req.headers?.["x-nexus-dev-key"];
  if (devKey && (reqKey === devKey || (Array.isArray(reqKey) && reqKey[0] === devKey))) {
    return true;
  }

  if (user.uid !== "guest" && user.emailVerified && user.email) {
    const allowlist = (process.env.DEVELOPER_EMAILS || process.env.ADMIN_EMAIL || "")
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    if (allowlist.includes(user.email.toLowerCase())) {
      return true;
    }
  }

  return false;
}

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
  const abortController = new AbortController();
  const abortRequest = () => abortController.abort();
  const requestTimeout = setTimeout(abortRequest, 55_000);
  req.on?.("aborted", abortRequest);
  res.on?.("close", () => {
    if (!res.writableEnded) abortRequest();
  });
  try {
    const body = await readJsonBody<{
      question?: unknown;
      processedQuery?: unknown;
      intent?: unknown;
      hits?: unknown;
      strictGrounding?: unknown;
      longContext?: unknown;
      citationsEnabled?: unknown;
      reranking?: unknown;
      availableDocNames?: unknown;
      history?: unknown;
      includeDebug?: unknown;
    }>(req);

    const question = typeof body.question === "string" ? body.question.trim() : "";
    if (!question || question.length > 4000) {
      sendJson(res, 400, { error: "question must be a non-empty string (max 4000 chars)." });
      return;
    }

    const processedQuery =
      typeof body.processedQuery === "string" ? body.processedQuery.trim().slice(0, 4000) : undefined;
    const rawIntent = typeof body.intent === "string" ? (body.intent as RagIntent) : undefined;
    const intent = rawIntent && ALLOWED_INTENTS.has(rawIntent) ? rawIntent : "factual";

    const availableDocNames = Array.isArray(body.availableDocNames)
      ? body.availableDocNames
          .filter((n): n is string => typeof n === "string")
          .slice(0, 20)
      : undefined;

    const result = await generateGroundedAnswer({
      question,
      processedQuery,
      intent,
      hits: normalizeRagHitInput(body.hits),
      strictGrounding: body.strictGrounding !== false,
      longContext: body.longContext !== false,
      citationsEnabled: body.citationsEnabled !== false,
      reranking: body.reranking !== false,
      availableDocNames,
      history: Array.isArray(body.history)
        ? body.history
            .slice(-6)
            .filter(
              (entry): entry is { role: "user" | "assistant"; content: string } =>
                Boolean(entry) &&
                typeof entry === "object" &&
                ((entry as { role?: unknown }).role === "user" ||
                  (entry as { role?: unknown }).role === "assistant") &&
                typeof (entry as { content?: unknown }).content === "string"
            )
            .map((entry) => ({
              role: entry.role,
              content: entry.content.slice(0, 2000),
            }))
        : [],
      signal: abortController.signal,
    });

    const canSendDebug =
      body.includeDebug === true && isDeveloperDebugAuthorized(req, user);

    const responsePayload: Record<string, unknown> = {
      answer: result.answer,
      groundedScore: result.groundedScore,
      usedCitationNumbers: result.usedCitationNumbers,
      rankedHits: result.rankedHits,
      notFound: result.notFound,
      generationMs: result.generationMs,
      rerankMs: result.rerankMs,
      model: result.model,
      intent: result.intent,
    };

    if (canSendDebug) {
      responsePayload.debug = {
        finalContext: result.finalContext,
        candidates: result.debugCandidates,
        rerankMs: result.rerankMs,
        generationMs: result.generationMs,
        model: result.model,
        intent: result.intent,
      };
    }

    logApiEvent("info", "rag.generate.ok", {
      route: "/api/rag/generate",
      durationMs: Date.now() - startedAt,
      uid: user.uid,
      model: result.model,
      intent: result.intent,
      groundedScore: result.groundedScore,
      notFound: result.notFound,
      rerankMs: result.rerankMs,
      generationMs: result.generationMs,
    });
    sendJson(res, 200, responsePayload);
  } catch (err) {
    const safe = sanitizeApiError(err, "RAG answer generation failed.");
    logApiEvent("error", "rag.generate.error", {
      route: "/api/rag/generate",
      statusCode: safe.statusCode,
      durationMs: Date.now() - startedAt,
      uid: user.uid,
      message: safe.message,
    });
    sendJson(res, safe.statusCode, { error: safe.message });
  } finally {
    clearTimeout(requestTimeout);
  }
}
