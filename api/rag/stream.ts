import type { VerifiedFirebaseUser } from "../_lib/auth.js";
import type { ApiRequest, ApiResponse } from "../_lib/http.js";
import {
  readJsonBody,
  requireAuthenticatedUser,
  sendJson,
  setSecurityHeaders,
} from "../_lib/http.js";
import {
  generateGroundedAnswerStream,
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
  if (process.env.NODE_ENV !== "production") return true;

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
    if (allowlist.includes(user.email.toLowerCase())) return true;
  }
  return false;
}

function writeSseEvent(res: ApiResponse, payload: Record<string, unknown>): void {
  if (!res.writableEnded) {
    const ev = typeof payload.type === "string" ? payload.type : "message";
    res.write(`event: ${ev}\ndata: ${JSON.stringify(payload)}\n\n`);
  }
}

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

  let body: {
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
  };

  try {
    body = await readJsonBody(req);
  } catch (err) {
    const safe = sanitizeApiError(err, "Invalid request body.");
    sendJson(res, 400, { error: safe.message });
    return;
  }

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
    ? body.availableDocNames.filter((n): n is string => typeof n === "string").slice(0, 20)
    : undefined;

  const canSendDebug = body.includeDebug === true && isDeveloperDebugAuthorized(req, user);

  // Switch to Server-Sent Events (SSE) for real token-by-token progressive streaming
  res.statusCode = 200;
  res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");

  const abortController = new AbortController();
  const streamTimeout = setTimeout(() => {
    abortController.abort();
  }, 55_000);
  res.on("close", () => {
    if (!res.writableEnded) {
      abortController.abort();
    }
  });

  try {
    const result = await generateGroundedAnswerStream(
      {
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
      },
      {
        signal: abortController.signal,
        onMeta: (meta) => {
          writeSseEvent(res, {
            type: "meta",
            rankedHits: meta.rankedHits,
            intent: meta.intent,
            rerankMs: meta.rerankMs,
          });
        },
        onDelta: (text) => {
          writeSseEvent(res, { type: "delta", text });
        },
      }
    );

    const donePayload: Record<string, unknown> = {
      type: "done",
      answer: result.answer,
      groundedScore: result.groundedScore,
      usedCitationNumbers: result.usedCitationNumbers,
      rankedHits: result.rankedHits,
      notFound: result.notFound,
      generationMs: result.generationMs,
      ttftMs: result.ttftMs,
      rerankMs: result.rerankMs,
      model: result.model,
      intent: result.intent,
    };

    if (canSendDebug) {
      donePayload.debug = {
        finalContext: result.finalContext,
        candidates: result.debugCandidates,
        rerankMs: result.rerankMs,
        generationMs: result.generationMs,
        model: result.model,
        intent: result.intent,
      };
    }

    writeSseEvent(res, donePayload);
    logApiEvent("info", "api.rag.stream.ok", {
      route: "/api/rag/stream",
      uid: user.uid,
      intent: result.intent,
      model: result.model,
      ttftMs: result.ttftMs,
      generationMs: result.generationMs,
      rerankMs: result.rerankMs,
      notFound: result.notFound,
      durationMs: Date.now() - startedAt,
    });
  } catch (err) {
    if (!abortController.signal.aborted) {
      const safe = sanitizeApiError(err, "RAG streaming failed. Please try again.");
      logApiEvent("error", "api.rag.stream.error", {
        route: "/api/rag/stream",
        uid: user.uid,
        statusCode: safe.statusCode,
        durationMs: Date.now() - startedAt,
      });
      writeSseEvent(res, {
        type: "error",
        error: safe.message,
        statusCode: safe.statusCode,
      });
    }
  } finally {
    clearTimeout(streamTimeout);
    if (!res.writableEnded) {
      res.end();
    }
  }
}
