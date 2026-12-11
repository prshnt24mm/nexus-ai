import { auth } from "../config/firebase";
import type { ExportManifest, RetrievalHit, StudyCard } from "../types/nexus";

export interface RagApiDebugPayload {
  finalContext: string;
  candidates: Array<{
    citationNumber: number;
    documentName: string;
    pageNumber: number;
    chunkIndex: number;
    semanticScore: number;
    lexicalScore: number;
    combinedScore: number;
    rerankScore?: number;
    kept: boolean;
    reason?: string;
    text: string;
  }>;
  rerankMs: number;
  ttftMs?: number;
  generationMs: number;
  model: string;
  intent: string;
}

export interface RagAnswerApiResponse {
  answer: string;
  groundedScore: number;
  usedCitationNumbers: number[];
  rankedHits?: RetrievalHit[];
  notFound: boolean;
  generationMs: number;
  ttftMs?: number;
  rerankMs?: number;
  model: string;
  intent?: string;
  debug?: RagApiDebugPayload;
}

export interface RagGeneratePayload {
  question: string;
  processedQuery?: string;
  intent?: string;
  hits: RetrievalHit[];
  strictGrounding: boolean;
  longContext: boolean;
  citationsEnabled?: boolean;
  reranking?: boolean;
  availableDocNames?: string[];
  history: Array<{ role: "user" | "assistant"; content: string }>;
  includeDebug?: boolean;
}

function resolveBaseUrl(overrideUrl?: string): string {
  const custom = (overrideUrl || "").trim().replace(/\/$/, "");
  if (custom) return custom;
  const envUrl = (import.meta.env.VITE_FUNCTIONS_BASE_URL || "").trim().replace(/\/$/, "");
  return envUrl;
}

async function getAuthHeaders(): Promise<Record<string, string>> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  const user = auth?.currentUser;
  if (user) {
    try {
      const token = await user.getIdToken();
      headers.Authorization = `Bearer ${token}`;
    } catch {
      // Proceed in guest mode when no active Firebase token is available
    }
  }
  return headers;
}

function isAbortError(err: unknown): boolean {
  return (
    (err instanceof DOMException && err.name === "AbortError") ||
    (err instanceof Error && err.name === "AbortError")
  );
}

async function fetchWithTimeout(
  url: string,
  options: RequestInit,
  timeoutMs: number
): Promise<Response> {
  const controller = new AbortController();
  const externalSignal = options.signal;

  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort();
    } else {
      externalSignal.addEventListener("abort", onExternalAbort, { once: true });
    }
  }

  let timedOut = false;
  const timer = window.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  try {
    return await fetch(url, {
      ...options,
      signal: controller.signal,
    });
  } catch (err) {
    if (timedOut) {
      throw new Error("The server took too long to respond. Please try again.");
    }
    throw err;
  } finally {
    window.clearTimeout(timer);
    if (externalSignal) {
      externalSignal.removeEventListener("abort", onExternalAbort);
    }
  }
}

async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => window.setTimeout(resolve, ms));
}

async function requestJson<T>(
  path: string,
  options: RequestInit = {},
  baseUrlOverride?: string,
  config?: { timeoutMs?: number; retries?: number }
): Promise<T> {
  const base = resolveBaseUrl(baseUrlOverride);
  const headers = await getAuthHeaders();
  const timeoutMs = config?.timeoutMs ?? 30_000;
  const maxRetries = config?.retries ?? 1;

  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const res = await fetchWithTimeout(
        `${base}${path}`,
        {
          ...options,
          headers: {
            ...headers,
            ...(options.headers || {}),
          },
        },
        timeoutMs
      );

      const text = await res.text();
      let parsed: unknown = {};
      try {
        parsed = text ? JSON.parse(text) : {};
      } catch {
        if (res.status >= 502 && res.status <= 504 && attempt < maxRetries) {
          await sleep(450 * Math.pow(2, attempt));
          continue;
        }
        throw new Error(`Unexpected response from server (HTTP ${res.status}).`);
      }

      if (!res.ok) {
        const errMessage =
          typeof parsed === "object" &&
          parsed !== null &&
          "error" in parsed &&
          typeof (parsed as { error?: unknown }).error === "string"
            ? (parsed as { error: string }).error
            : `Request failed with HTTP ${res.status}`;

        // Retry only transient gateway/availability failures (never 4xx client validation/rate-limit)
        if ((res.status === 502 || res.status === 503 || res.status === 504) && attempt < maxRetries) {
          lastError = new Error(errMessage);
          await sleep(450 * Math.pow(2, attempt));
          continue;
        }
        throw new Error(errMessage);
      }

      return parsed as T;
    } catch (err) {
      if (isAbortError(err)) {
        throw err;
      }
      lastError = err;
      const msg = err instanceof Error ? err.message : "";
      const isTransientNetwork =
        /failed to fetch|networkerror|load failed|took too long/i.test(msg);
      if (isTransientNetwork && attempt < maxRetries) {
        await sleep(450 * Math.pow(2, attempt));
        continue;
      }
      throw err;
    }
  }

  throw lastError instanceof Error ? lastError : new Error("Network request failed.");
}

export async function checkApiHealth(baseUrlOverride?: string): Promise<{
  status: string;
  runtime: string;
  geminiConfigured: boolean;
  firebaseProjectConfigured: boolean;
  firebaseStorageEnabled?: boolean;
  streamingEnabled?: boolean;
  vectorStore: string;
  qdrantConfigured: boolean;
  supportedFormats: string[];
  maxUploadMb: number;
  generationModel: string;
  embeddingModel: string;
  timestamp: string;
}> {
  return requestJson("/api/health", { method: "GET" }, baseUrlOverride, {
    timeoutMs: 10_000,
    retries: 1,
  });
}

export async function extractDocumentTextApi(
  payload: {
    fileName: string;
    fileType: "PDF" | "DOCX" | "TXT" | "MD" | "CSV";
    base64Data?: string;
    rawText?: string;
  },
  baseUrlOverride?: string
): Promise<{ text: string; charCount: number; pageCount: number }> {
  return requestJson(
    "/api/extract-document",
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
    baseUrlOverride,
    { timeoutMs: 35_000, retries: 1 }
  );
}

const CLIENT_EMBED_BATCH_SIZE = 80;

export async function embedTextsApi(
  texts: string[],
  baseUrlOverride?: string,
  signal?: AbortSignal
): Promise<{ embeddings: number[][]; dimensions: number; model: string; cacheHits?: number }> {
  if (texts.length <= CLIENT_EMBED_BATCH_SIZE) {
    return requestJson(
      "/api/embed",
      {
        method: "POST",
        body: JSON.stringify({ texts }),
        signal,
      },
      baseUrlOverride,
      { timeoutMs: 30_000, retries: 1 }
    );
  }

  const allEmbeddings: number[][] = [];
  let dimensions = 0;
  let model = "";
  let totalCacheHits = 0;

  for (let i = 0; i < texts.length; i += CLIENT_EMBED_BATCH_SIZE) {
    if (signal?.aborted) {
      throw new DOMException("Embedding request aborted.", "AbortError");
    }
    const batch = texts.slice(i, i + CLIENT_EMBED_BATCH_SIZE);
    const res = await requestJson<{
      embeddings: number[][];
      dimensions: number;
      model: string;
      cacheHits?: number;
    }>(
      "/api/embed",
      {
        method: "POST",
        body: JSON.stringify({ texts: batch }),
        signal,
      },
      baseUrlOverride,
      { timeoutMs: 35_000, retries: 1 }
    );
    allEmbeddings.push(...res.embeddings);
    if (res.dimensions > 0) dimensions = res.dimensions;
    if (res.model) model = res.model;
    totalCacheHits += res.cacheHits ?? 0;
  }

  return {
    embeddings: allEmbeddings,
    dimensions,
    model,
    cacheHits: totalCacheHits,
  };
}

export async function generateRagAnswerApi(
  payload: RagGeneratePayload,
  baseUrlOverride?: string,
  signal?: AbortSignal
): Promise<RagAnswerApiResponse> {
  const extraHeaders: Record<string, string> = {};
  if (payload.includeDebug) {
    extraHeaders["X-Nexus-Dev-Debug"] = "1";
  }
  return requestJson(
    "/api/rag/generate",
    {
      method: "POST",
      headers: extraHeaders,
      body: JSON.stringify(payload),
      signal,
    },
    baseUrlOverride,
    { timeoutMs: 45_000, retries: 0 }
  );
}

/**
 * True token-by-token streaming RAG client via SSE (/api/rag/stream).
 * Supports AbortSignal cancellation and progressive delta rendering.
 */
export async function streamRagAnswerApi(
  payload: RagGeneratePayload,
  callbacks: {
    signal?: AbortSignal;
    onMeta?: (meta: {
      rankedHits: RetrievalHit[];
      rerankMs: number;
      model: string;
      intent: string;
    }) => void;
    onDelta?: (delta: string, accumulated: string) => void;
  } = {},
  baseUrlOverride?: string
): Promise<RagAnswerApiResponse> {
  const base = resolveBaseUrl(baseUrlOverride);
  const headers = await getAuthHeaders();
  headers.Accept = "text/event-stream";
  if (payload.includeDebug) {
    headers["X-Nexus-Dev-Debug"] = "1";
  }

  const res = await fetchWithTimeout(
    `${base}/api/rag/stream`,
    {
      method: "POST",
      headers,
      body: JSON.stringify(payload),
      signal: callbacks.signal,
    },
    48_000
  );

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    let errMsg = `Streaming request failed (HTTP ${res.status})`;
    try {
      const parsed = JSON.parse(text) as { error?: string };
      if (parsed?.error) errMsg = parsed.error;
    } catch {
      // keep default
    }
    throw new Error(errMsg);
  }

  // Fallback if proxy returned JSON instead of SSE
  const contentType = res.headers.get("content-type") || "";
  if (contentType.includes("application/json")) {
    return (await res.json()) as RagAnswerApiResponse;
  }

  if (!res.body) {
    throw new Error("Streaming response body was unavailable.");
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let accumulated = "";
  let finalResponse: RagAnswerApiResponse | null = null;
  let streamError: string | null = null;
  let timedOut = false;
  const streamDeadlineTimer = window.setTimeout(() => {
    timedOut = true;
    void reader.cancel();
  }, 48_000);
  const cancelStreamOnAbort = () => {
    void reader.cancel();
  };
  callbacks.signal?.addEventListener("abort", cancelStreamOnAbort, { once: true });

  const processEventBlock = (block: string) => {
    const lines = block.split("\n");
    let eventName = "message";
    const dataLines: string[] = [];

    for (const line of lines) {
      if (line.startsWith("event:")) {
        eventName = line.slice(6).trim();
      } else if (line.startsWith("data:")) {
        dataLines.push(line.slice(5).trim());
      }
    }

    if (dataLines.length === 0) return;
    const rawData = dataLines.join("\n");
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(rawData) as Record<string, unknown>;
    } catch {
      return;
    }

    const kind = typeof parsed.type === "string" ? parsed.type : eventName;

    if (kind === "meta") {
      callbacks.onMeta?.({
        rankedHits: Array.isArray(parsed.rankedHits) ? (parsed.rankedHits as RetrievalHit[]) : [],
        rerankMs: typeof parsed.rerankMs === "number" ? parsed.rerankMs : 0,
        model: typeof parsed.model === "string" ? parsed.model : "",
        intent: typeof parsed.intent === "string" ? parsed.intent : "factual",
      });
    } else if (kind === "delta") {
      const text = typeof parsed.text === "string" ? parsed.text : "";
      if (text) {
        accumulated += text;
        callbacks.onDelta?.(text, accumulated);
      }
    } else if (kind === "done") {
      finalResponse = parsed as unknown as RagAnswerApiResponse;
    } else if (kind === "error") {
      streamError =
        typeof parsed.error === "string" ? parsed.error : "Streaming response failed.";
    }
  };

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, "\n");

      let sepIdx = buffer.indexOf("\n\n");
      while (sepIdx !== -1) {
        const block = buffer.slice(0, sepIdx).trim();
        buffer = buffer.slice(sepIdx + 2);
        if (block && !block.startsWith(":")) {
          processEventBlock(block);
        }
        sepIdx = buffer.indexOf("\n\n");
      }
    }

    if (buffer.trim() && !buffer.trim().startsWith(":")) {
      processEventBlock(buffer.trim());
    }
  } finally {
    window.clearTimeout(streamDeadlineTimer);
    callbacks.signal?.removeEventListener("abort", cancelStreamOnAbort);
    try {
      reader.releaseLock();
    } catch {
      // ignore
    }
  }

  if (streamError) {
    throw new Error(streamError);
  }
  if (callbacks.signal?.aborted) {
    throw new DOMException("Streaming request aborted.", "AbortError");
  }
  if (timedOut) {
    throw new Error("The AI stream timed out. Please try again.");
  }
  if (!finalResponse) {
    throw new Error("Stream closed before final response was received.");
  }
  return finalResponse;
}

export async function generateStudyCardsApi(
  payload: {
    passages: Array<{ documentName: string; pageNumber: number; text: string }>;
    count?: number;
  },
  baseUrlOverride?: string
): Promise<{ cards: StudyCard[] }> {
  return requestJson(
    "/api/study/generate",
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
    baseUrlOverride,
    { timeoutMs: 40_000, retries: 1 }
  );
}

export async function fetchExportManifestApi(): Promise<ExportManifest> {
  return requestJson("/api/export/manifest", { method: "GET" }, undefined, {
    timeoutMs: 12_000,
    retries: 1,
  });
}

export async function downloadNexusZip(): Promise<void> {
  const res = await fetchWithTimeout("/api/export/zip", { method: "GET" }, 30_000);
  if (!res.ok) {
    throw new Error(`Could not generate project ZIP (HTTP ${res.status}).`);
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "nexus-ai-final.zip";
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}
