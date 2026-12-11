export type LogLevel = "info" | "warn" | "error";

const SECRET_PATTERNS = [
  /AIza[0-9A-Za-z_-]{20,}/g,
  /AQ\.[0-9A-Za-z_-]{20,}/g,
  /Bearer\s+[A-Za-z0-9._-]+/gi,
  /sk-[A-Za-z0-9]{16,}/g,
  /-----BEGIN [A-Z ]+PRIVATE KEY-----[\s\S]*?-----END [A-Z ]+PRIVATE KEY-----/g,
];

export function redactSecrets(value: string): string {
  let clean = value;
  for (const pattern of SECRET_PATTERNS) {
    clean = clean.replace(pattern, "[REDACTED]");
  }
  return clean;
}

export function logApiEvent(
  level: LogLevel,
  event: string,
  meta: Record<string, unknown> = {}
): void {
  if (process.env.VITEST === "true" && level === "info") {
    return;
  }
  const safeMeta: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(meta)) {
    if (/key|token|secret|password|authorization/i.test(k)) {
      safeMeta[k] = "[REDACTED]";
    } else if (typeof v === "string") {
      safeMeta[k] = redactSecrets(v.slice(0, 300));
    } else {
      safeMeta[k] = v;
    }
  }

  const record = {
    ts: new Date().toISOString(),
    level,
    event,
    ...safeMeta,
  };

  if (level === "error") {
    console.error(JSON.stringify(record));
  } else if (level === "warn") {
    console.warn(JSON.stringify(record));
  } else {
    console.log(JSON.stringify(record));
  }
}

export function sanitizeApiError(
  err: unknown,
  fallbackMessage: string
): { statusCode: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err ?? "");
  const lower = raw.toLowerCase();

  if (/api[_ ]?key.*(?:invalid|expired|missing|not valid)|permission_denied|403/i.test(raw)) {
    return {
      statusCode: 503,
      message:
        "Gemini API key is missing or invalid on the server. Check GEMINI_API_KEY in your environment variables.",
    };
  }
  if (/429|resource_exhausted|quota|rate limit/i.test(raw)) {
    const dailyQuota = /per[_\s]?day|daily.*quota|quota.*daily/i.test(raw);
    const retryMatch =
      raw.match(/retry in\s+([\d.]+)\s*(?:s|seconds?)/i) ??
      raw.match(/retryDelay["']?\s*:\s*["']?([\d.]+)s/i);
    const retrySeconds = retryMatch ? Math.ceil(Number(retryMatch[1])) : 0;
    const message = dailyQuota
      ? "Gemini's daily quota for this model or API key is exhausted. Check Google AI Studio quota/reset details; waiting a few seconds will not restore it."
      : retrySeconds > 0
        ? `Gemini is rate-limiting this request. The provider suggests retrying in about ${retrySeconds} seconds.`
        : "Gemini quota or rate limit reached for this API key/model. Check the model's quota in Google AI Studio; automatic long retries are disabled.";
    return {
      statusCode: 429,
      message,
    };
  }
  if (/503|unavailable|high demand|overloaded/i.test(raw)) {
    return {
      statusCode: 503,
      message:
        "AI model is experiencing temporary high demand. Please retry in a moment.",
    };
  }
  if (/timed out|timeout|aborted|etimedout/i.test(lower)) {
    return {
      statusCode: 504,
      message: "The AI request timed out. Please try again with a shorter query or fewer passages.",
    };
  }
  if (/econnreset|enotfound|fetch failed|network/i.test(lower)) {
    return {
      statusCode: 502,
      message: "Temporary network error reaching the AI provider. Please try again.",
    };
  }

  return {
    statusCode: 500,
    message: fallbackMessage,
  };
}
