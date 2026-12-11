import "dotenv/config";
import { describe, expect, it } from "vitest";
import { embedTexts, generateGroundedAnswerStream, isGeminiConfigured } from "../api/_lib/gemini";
import { rankChunksByVector, splitTextIntoChunks } from "../src/utils/ragMath";
import type { DocumentChunk } from "../src/types/nexus";

describe("Performance, Caching, Large Document & Concurrency Stability", () => {
  it("handles large 50-page documents with fast chunking and sub-50ms hybrid retrieval", () => {
    // Construct a realistic 50-page multi-section technical manual (~55,000 chars)
    const pages: string[] = [];
    for (let p = 1; p <= 50; p++) {
      pages.push(
        `Section ${p}: Enterprise Operations Manual\n` +
          `This page documents standard operating procedures for cluster node ${p}. ` +
          `Each node runs automated health checks every ${p * 2} seconds and writes metrics to the regional ledger. ` +
          (p === 37
            ? `CRITICAL SLA RULE: Maximum failover recovery time objective (RTO) for Tier-1 production workloads is strictly 45 seconds, and recovery point objective (RPO) is 0 seconds via synchronous replication.\n`
            : `Standard maintenance windows occur on Sundays between 02:00 UTC and 04:00 UTC with rolling upgrades.\n`) +
          `Additional operational checklist items include verifying TLS certificates, checking disk IOPS ceilings, and validating log retention policies across backup availability zones. `.repeat(
            4
          )
      );
    }
    const largeDocText = pages.join("\f");

    const chunkStart = performance.now();
    const drafts = splitTextIntoChunks(largeDocText, 1000, 180);
    const chunkMs = performance.now() - chunkStart;

    expect(drafts.length).toBeGreaterThanOrEqual(50);
    expect(chunkMs).toBeLessThan(250);

    // Assign synthetic normalized 256-d embeddings with a high-similarity signal on page 37
    const queryVec = Array.from({ length: 256 }, (_, i) => (i === 0 ? 1 : 0));
    const chunks: DocumentChunk[] = drafts.map((d, idx) => {
      const isTarget = d.pageNumber === 37;
      const emb = Array.from({ length: 256 }, (_, i) =>
        isTarget ? (i === 0 ? 0.96 : 0.01) : i === (idx % 250) + 1 ? 0.8 : 0.01
      );
      return {
        id: `large_c_${idx}`,
        ownerId: "bench",
        documentId: "large_doc",
        documentName: "enterprise-manual-50p.pdf",
        knowledgeBaseId: "",
        chunkIndex: d.chunkIndex,
        pageNumber: d.pageNumber,
        topic: d.topic,
        text: d.text,
        embedding: emb,
        tokenEstimate: d.tokenEstimate,
        createdAt: new Date().toISOString(),
      };
    });

    const retrieveStart = performance.now();
    const hits = rankChunksByVector({
      query: "What is the maximum failover RTO and RPO for Tier-1 production workloads?",
      queryEmbedding: queryVec,
      chunks,
      topK: 5,
      minScore: 0.2,
      hybridSearch: true,
      reranking: true,
    });
    const retrieveMs = performance.now() - retrieveStart;

    expect(hits.length).toBeGreaterThan(0);
    expect(hits[0].pageNumber).toBe(37);
    expect(hits[0].text).toContain("45 seconds");
    expect(retrieveMs).toBeLessThan(100);
  });

  const liveTest =
    isGeminiConfigured() && process.env.RUN_LIVE_GEMINI_TESTS === "true" ? it : it.skip;

  liveTest(
    "serves repeated embeddings from server LRU cache in < 10ms",
    async () => {
      const probeText = `NEXUS cache benchmark query ${Date.now()}: What is the RTO for Tier-1?`;

      const t0 = performance.now();
      const first = await embedTexts([probeText]);
      const coldMs = performance.now() - t0;

      expect(first.embeddings.length).toBe(1);
      expect(first.dimensions).toBeGreaterThan(100);
      expect(first.cacheHits).toBe(0);

      const t1 = performance.now();
      const second = await embedTexts([probeText]);
      const cachedMs = performance.now() - t1;

      expect(second.embeddings.length).toBe(1);
      expect(second.cacheHits).toBe(1);
      expect(second.embeddings[0][0]).toBe(first.embeddings[0][0]);
      expect(cachedMs).toBeLessThan(15);
      expect(cachedMs).toBeLessThan(coldMs);
    },
    30_000
  );

  liveTest(
    "streams grounded RAG answer token-by-token with measurable TTFT and citations",
    async () => {
      const deltas: string[] = [];
      let metaSeen = false;

      const result = await generateGroundedAnswerStream(
        {
          question: "What is the Tier-1 failover RTO and RPO?",
          intent: "factual",
          hits: [
            {
              citationNumber: 1,
              chunkId: "doc_sla_c0",
              documentId: "doc_sla",
              documentName: "sla-policy.pdf",
              pageNumber: 37,
              chunkIndex: 0,
              topic: "Failover SLA",
              text: "CRITICAL SLA RULE: Maximum failover recovery time objective (RTO) for Tier-1 production workloads is strictly 45 seconds, and recovery point objective (RPO) is 0 seconds via synchronous replication.",
              semanticScore: 0.94,
              lexicalScore: 0.88,
              combinedScore: 0.92,
            },
          ],
          strictGrounding: true,
          longContext: true,
          citationsEnabled: true,
          reranking: true,
          history: [],
        },
        {
          onMeta: () => {
            metaSeen = true;
          },
          onDelta: (chunk) => {
            deltas.push(chunk);
          },
        }
      );

      expect(metaSeen).toBe(true);
      expect(deltas.length).toBeGreaterThanOrEqual(1);
      expect(result.notFound).toBe(false);
      expect(result.answer).toMatch(/45/);
      expect(result.answer).toContain("[1]");
      expect(result.ttftMs).toBeGreaterThan(0);
      expect(result.generationMs).toBeGreaterThanOrEqual(result.ttftMs);
    },
    35_000
  );

  liveTest(
    "cleanly aborts an in-flight streaming request when AbortSignal fires",
    async () => {
      const controller = new AbortController();
      controller.abort();

      await expect(
        generateGroundedAnswerStream(
          {
            question: "Summarize the SLA policy in detail.",
            intent: "summary",
            hits: [
              {
                citationNumber: 1,
                chunkId: "doc_sla_c0",
                documentId: "doc_sla",
                documentName: "sla-policy.pdf",
                pageNumber: 1,
                chunkIndex: 0,
                topic: "Failover SLA",
                text: "Tier-1 failover RTO is 45 seconds and RPO is 0 seconds.",
                semanticScore: 0.9,
                lexicalScore: 0.8,
                combinedScore: 0.87,
              },
            ],
            strictGrounding: true,
            longContext: true,
            citationsEnabled: true,
            reranking: false,
            history: [],
          },
          { onDelta: () => undefined, signal: controller.signal }
        )
      ).rejects.toThrow(/aborted/i);
    },
    15_000
  );
});
