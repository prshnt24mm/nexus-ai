import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  generateGroundedAnswer,
  generateGroundedAnswerStream,
} from "../api/_lib/gemini";
import { sanitizeApiError } from "../api/_lib/logger";

const originalOpenAIEnv = {
  enabled: process.env.ENABLE_OPENAI_FALLBACK,
  apiKey: process.env.OPENAI_API_KEY,
};

function answerInput() {
  return {
    question: "What is the recovery time?",
    hits: [
      {
        citationNumber: 1,
        chunkId: "chunk-1",
        documentId: "doc-1",
        documentName: "policy.pdf",
        chunkIndex: 0,
        pageNumber: 2,
        topic: "Recovery",
        text: "The maximum recovery time is 45 seconds.",
        semanticScore: 0.9,
        lexicalScore: 0.8,
        combinedScore: 0.85,
      },
    ],
    strictGrounding: true,
    longContext: true,
    citationsEnabled: true,
    reranking: false,
    history: [],
  };
}

function providerError(status: number, message: string): Error & { status: number } {
  return Object.assign(new Error(message), { status });
}

describe("Gemini-only provider behavior", () => {
  afterEach(() => {
    if (originalOpenAIEnv.enabled === undefined) delete process.env.ENABLE_OPENAI_FALLBACK;
    else process.env.ENABLE_OPENAI_FALLBACK = originalOpenAIEnv.enabled;
    if (originalOpenAIEnv.apiKey === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = originalOpenAIEnv.apiKey;
  });

  it("uses the Gemini generator for grounded answers and returns its model", async () => {
    const generateGemini = vi.fn(async (request: { prompt: string }) => {
      expect(request.prompt).toContain("The maximum recovery time is 45 seconds.");
      return {
        text: "The maximum recovery time is 45 seconds [1].",
        model: "gemini:test",
      };
    });

    const result = await generateGroundedAnswer(answerInput(), generateGemini);

    expect(generateGemini).toHaveBeenCalledTimes(1);
    expect(result.model).toBe("gemini:test");
    expect(result.answer).toContain("[1]");
    expect(result.usedCitationNumbers).toEqual([1]);
  });

  it.each([429, 500, 503])(
    "propagates Gemini HTTP %s without contacting a secondary provider",
    async (status) => {
      const generateGemini = vi.fn(async () => {
        throw providerError(status, `Gemini returned HTTP ${status}.`);
      });

      await expect(generateGroundedAnswer(answerInput(), generateGemini)).rejects.toMatchObject({
        status,
      });
      expect(generateGemini).toHaveBeenCalledTimes(1);
    }
  );

  it("propagates Gemini timeouts without retrying through another provider", async () => {
    const generateGemini = vi.fn(async () => {
      throw new Error("Gemini request timed out.");
    });

    await expect(generateGroundedAnswer(answerInput(), generateGemini)).rejects.toThrow(/timed out/i);
    expect(generateGemini).toHaveBeenCalledTimes(1);
  });

  it.each([400, 401, 403])(
    "does not retry Gemini HTTP %s input or authorization errors",
    async (status) => {
      const generateGemini = vi.fn(async () => {
        throw providerError(status, `Gemini returned HTTP ${status}.`);
      });

      await expect(generateGroundedAnswer(answerInput(), generateGemini)).rejects.toMatchObject({
        status,
      });
      expect(generateGemini).toHaveBeenCalledTimes(1);
    }
  );

  it("ignores legacy OpenAI fallback flags", async () => {
    process.env.ENABLE_OPENAI_FALLBACK = "true";
    process.env.OPENAI_API_KEY = "test-key-must-not-be-used";
    const generateGemini = vi.fn(async () => ({
      text: "Gemini answer [1].",
      model: "gemini:test",
    }));

    const result = await generateGroundedAnswer(answerInput(), generateGemini);

    expect(generateGemini).toHaveBeenCalledTimes(1);
    expect(result.model).toBe("gemini:test");
  });

  it("propagates an aborted Gemini request without starting another provider", async () => {
    const controller = new AbortController();
    controller.abort();
    const generateGemini = vi.fn(async () => {
      throw new Error("Request aborted by client.");
    });

    await expect(
      generateGroundedAnswer({ ...answerInput(), signal: controller.signal }, generateGemini)
    ).rejects.toThrow(/aborted/i);
    expect(generateGemini).toHaveBeenCalledTimes(1);
  });

  it("sanitizes Gemini failures without exposing provider or document content", () => {
    const safe = sanitizeApiError(
      new Error("429 RESOURCE_EXHAUSTED sk-secret private document contents"),
      "RAG answer generation failed."
    );

    expect(safe.statusCode).toBe(429);
    expect(safe.message).toMatch(/quota|rate limit/i);
    expect(safe.message).not.toContain("sk-secret");
    expect(safe.message).not.toContain("private document contents");
  });

  it.each([
    [401, "Gemini API key invalid: sk-secret", 503, "API key is missing or invalid"],
    [403, "403 permission_denied", 503, "API key is missing or invalid"],
    [429, "429 RESOURCE_EXHAUSTED daily quota exceeded", 429, "daily quota"],
    [429, "429 rate limit retry in 2s", 429, "retrying in about 2 seconds"],
    [503, "503 UNAVAILABLE high demand", 503, "high demand"],
    [504, "Gemini request timed out", 504, "request timed out"],
    [502, "temporary network error: fetch failed", 502, "Temporary network error"],
  ])(
    "maps Gemini failure status %s to a safe user-facing message",
    (status, providerMessage, expectedStatus, expectedMessage) => {
      const safe = sanitizeApiError(
        providerError(status, providerMessage),
        "RAG answer generation failed."
      );

      expect(safe.statusCode).toBe(expectedStatus);
      expect(safe.message.toLowerCase()).toContain(String(expectedMessage).toLowerCase());
      expect(safe.message).not.toContain("sk-secret");
    }
  );

  it("preserves retrieved context and validated citations in Gemini RAG answers", async () => {
    const generateGemini = vi.fn(async (request: { prompt: string }) => {
      expect(request.prompt).toContain("The maximum recovery time is 45 seconds.");
      return {
        text: "The maximum recovery time is 45 seconds [1]. Unsupported claim [99].",
        model: "gemini:test",
      };
    });

    const result = await generateGroundedAnswer(answerInput(), generateGemini);

    expect(result.model).toBe("gemini:test");
    expect(result.answer).toContain("[1]");
    expect(result.answer).not.toContain("[99]");
    expect(result.usedCitationNumbers).toEqual([1]);
  });

  it("streams a grounded Gemini answer and preserves its page citation", async () => {
    const deltas: string[] = [];
    const streamGemini = vi.fn(
      async (_request: { prompt: string }, onDelta: (text: string) => void) => {
        onDelta("The maximum recovery time is 45 seconds ");
        onDelta("[1].");
        return {
          text: "The maximum recovery time is 45 seconds [1].",
          model: "gemini:test",
        };
      }
    );

    const result = await generateGroundedAnswerStream(
      answerInput(),
      { onDelta: (delta) => deltas.push(delta) },
      streamGemini
    );

    expect(streamGemini).toHaveBeenCalledTimes(1);
    expect(result.model).toBe("gemini:test");
    expect(result.answer).toContain("[1]");
    expect(result.usedCitationNumbers).toEqual([1]);
    expect(deltas.join("")).toBe(result.answer);
  });

  it("does not retry after Gemini has emitted partial stream content", async () => {
    const deltas: string[] = [];
    const streamGemini = vi.fn(async (_request, onDelta: (text: string) => void) => {
      onDelta("Partial answer");
      throw providerError(429, "Gemini quota exhausted.");
    });

    await expect(
      generateGroundedAnswerStream(
        answerInput(),
        { onDelta: (delta) => deltas.push(delta) },
        streamGemini
      )
    ).rejects.toMatchObject({ status: 429 });

    expect(streamGemini).toHaveBeenCalledTimes(1);
    expect(deltas).toEqual(["Partial answer"]);
  });

  it("contains no OpenAI SDK, API calls, or OpenAI dependency in runtime configuration", () => {
    const apiDirectory = path.resolve(process.cwd(), "api");
    const apiFiles: string[] = [];
    const visit = (directory: string) => {
      for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
        const fullPath = path.join(directory, entry.name);
        if (entry.isDirectory()) visit(fullPath);
        else if (/\.ts$/.test(entry.name)) apiFiles.push(fullPath);
      }
    };
    visit(apiDirectory);

    for (const file of apiFiles) {
      expect(fs.readFileSync(file, "utf8"), path.relative(apiDirectory, file)).not.toMatch(
        /openai|OPENAI_/i
      );
    }

    const packageJson = JSON.parse(
      fs.readFileSync(path.resolve(process.cwd(), "package.json"), "utf8")
    );
    expect(packageJson.dependencies).not.toHaveProperty("openai");
    expect(fs.readFileSync(path.resolve(process.cwd(), ".env.example"), "utf8")).not.toMatch(
      /OPENAI_/
    );
  });
});
