import { EventEmitter } from "node:events";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ApiRequest, ApiResponse } from "../api/_lib/http";

const { generateStreamMock } = vi.hoisted(() => ({
  generateStreamMock: vi.fn(),
}));

vi.mock("../api/_lib/gemini", () => ({
  generateGroundedAnswerStream: generateStreamMock,
  normalizeRagHitInput: (value: unknown) => (Array.isArray(value) ? value : []),
}));

import ragStreamHandler from "../api/rag/stream";

class MockResponse extends EventEmitter {
  statusCode = 200;
  writableEnded = false;
  headers: Record<string, string> = {};
  body = "";

  setHeader(name: string, value: string | number): this {
    this.headers[name.toLowerCase()] = String(value);
    return this;
  }

  write(chunk: string): boolean {
    this.body += chunk;
    return true;
  }

  end(chunk?: string): this {
    if (chunk) this.body += chunk;
    this.writableEnded = true;
    return this;
  }
}

describe("RAG stream API contract", () => {
  beforeEach(() => {
    generateStreamMock.mockReset();
  });

  it("supports guest requests and emits SSE meta, delta, and done events", async () => {
    generateStreamMock.mockImplementation(async (_input, callbacks) => {
      callbacks.onMeta?.({ rankedHits: [], intent: "general_chat", rerankMs: 0 });
      callbacks.onDelta("Namaste!");
      return {
        answer: "Namaste!",
        groundedScore: 0,
        usedCitationNumbers: [],
        rankedHits: [],
        notFound: false,
        generationMs: 5,
        ttftMs: 2,
        rerankMs: 0,
        model: "gemini:test",
        intent: "general_chat",
        finalContext: "",
        debugCandidates: [],
      };
    });

    const req = {
      method: "POST",
      headers: {},
      body: { question: "Namaste", hits: [] },
      socket: { remoteAddress: "127.0.0.1" },
    } as unknown as ApiRequest;
    const res = new MockResponse() as unknown as ApiResponse;

    await ragStreamHandler(req, res);

    const response = res as unknown as MockResponse;
    expect(response.statusCode).toBe(200);
    expect(response.headers["content-type"]).toContain("text/event-stream");
    expect(response.body).toContain("event: meta");
    expect(response.body).toContain('"type":"delta","text":"Namaste!"');
    expect(response.body).toContain('"type":"done"');
    expect(response.body).toContain('"groundedScore":0');
    expect(generateStreamMock).toHaveBeenCalledTimes(1);
  });
});
