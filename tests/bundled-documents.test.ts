import { afterEach, describe, expect, it, vi } from "vitest";
import { rerankPassages } from "../api/_lib/gemini";
import { rankChunksByVector } from "../src/utils/ragMath";

const { extractPdfTextMock } = vi.hoisted(() => ({
  extractPdfTextMock: vi.fn(),
}));

vi.mock("../src/services/pdfTextExtractor", () => ({
  extractPdfTextInBrowser: extractPdfTextMock,
}));

import {
  BUNDLED_PDF_FILES,
  getBundledDocumentCorpus,
  hasRelevantBundledPassage,
} from "../src/services/bundledDocuments";
import { processUserQuery } from "../src/utils/queryProcessor";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("shared PDF RAG corpus", () => {
  it("extracts all bundled PDFs into page-cited passages searchable without stored vectors", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(new Uint8Array([37, 80, 68, 70, 45, 49]), { status: 200 })
      )
    );
    extractPdfTextMock.mockImplementation(async (file: File) => {
      const text = file.name.includes("Classification")
        ? "--- Page 2 ---\nClassification assigns data items to known classes using learned patterns."
        : file.name.includes("Clustering")
          ? "--- Page 4 ---\nClustering groups similar records without predefined labels."
          : "--- Page 6 ---\nThis unit covers measures and methods used for analysis.";
      return { text, pageCount: 6 };
    });

    const corpus = await getBundledDocumentCorpus(850, 120);
    const hits = rankChunksByVector({
      query: "classification assigns known classes",
      queryEmbedding: [],
      chunks: corpus.chunks,
      topK: 3,
      minScore: 0.15,
      hybridSearch: true,
      reranking: false,
    });

    expect(BUNDLED_PDF_FILES).toHaveLength(3);
    expect(corpus.documents.map((doc) => doc.name)).toEqual([...BUNDLED_PDF_FILES]);
    expect(corpus.chunks.every((chunk) => chunk.embedding.length === 0)).toBe(true);
    expect(hits[0]).toMatchObject({
      documentName: "Unit-03-Classification.pdf",
      pageNumber: 2,
    });
    expect(hits[0].lexicalScore).toBeGreaterThanOrEqual(0.4);
    const reranked = await rerankPassages({
      question: "classification assigns known classes",
      hits: [hits[0]],
      intent: "factual",
    });
    expect(reranked.keptHits).toHaveLength(1);
    expect(reranked.rerankMs).toBe(0);

    const quizQuery = "Quiz me on classification";
    const processed = processUserQuery({
      question: quizQuery,
      documents: corpus.documents.map(({ id, name }) => ({ id, name })),
    });
    expect(processed.intent).toBe("mcq");
    expect(hasRelevantBundledPassage(quizQuery, corpus.chunks)).toBe(true);
    expect(hasRelevantBundledPassage("Recommend a movie", corpus.chunks)).toBe(false);
  });

  it("reports a missing bundled PDF instead of silently omitting it", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(null, { status: 404 }))
    );

    await expect(getBundledDocumentCorpus(851, 120)).rejects.toThrow(
      'Could not load shared PDF "MAS-Unit-2.pptx.pdf" (HTTP 404).'
    );
  });
});
