import { describe, expect, it } from "vitest";
import type { DocumentChunk } from "../src/types/nexus";
import { getAvailableDocumentCount, getBundledDocumentNames } from "../src/services/bundledDocuments";
import { BUNDLED_PDF_FILES } from "../src/data/bundledPdfs";
import { selectStudyPassages } from "../src/utils/studyAssistant";

function makeChunk(
  documentId: string,
  documentName: string,
  chunkIndex: number,
  pageNumber: number
): DocumentChunk {
  return {
    id: `${documentId}_${chunkIndex}`,
    ownerId: "test",
    documentId,
    documentName,
    knowledgeBaseId: "",
    chunkIndex,
    pageNumber,
    topic: "",
    text: `${documentName} passage ${chunkIndex}`,
    embedding: [],
    tokenEstimate: 5,
    createdAt: "2026-01-01T00:00:00.000Z",
  };
}

describe("preloaded documents and study passages", () => {
  it("counts the three bundled PDFs and avoids double-counting an uploaded copy", () => {
    expect(getAvailableDocumentCount()).toBe(3);
    expect(
      getBundledDocumentNames([{ name: BUNDLED_PDF_FILES[0].toLowerCase() }])
    ).toHaveLength(2);
    expect(
      getAvailableDocumentCount([
        { name: BUNDLED_PDF_FILES[0] },
        { name: "My notes.pdf" },
      ])
    ).toBe(4);
  });

  it("samples study passages from each document within the API limit and keeps page sources", () => {
    const chunks = [
      makeChunk("doc-a", "Unit-03-Classification.pdf", 1, 2),
      makeChunk("doc-a", "Unit-03-Classification.pdf", 0, 1),
      makeChunk("doc-a", "Unit-03-Classification.pdf", 2, 3),
      makeChunk("doc-b", "Unit-04-Clustering.pdf", 0, 4),
      makeChunk("doc-c", "MAS-Unit-2.pptx.pdf", 0, 6),
    ];

    const passages = selectStudyPassages(chunks, 12);

    expect(passages).toHaveLength(5);
    expect(new Set(passages.map((passage) => passage.documentName))).toEqual(
      new Set(["Unit-03-Classification.pdf", "Unit-04-Clustering.pdf", "MAS-Unit-2.pptx.pdf"])
    );
    expect(passages.find((passage) => passage.documentName === "Unit-03-Classification.pdf"))
      .toMatchObject({ pageNumber: 1, text: "Unit-03-Classification.pdf passage 0" });
    expect(selectStudyPassages(chunks, 2)).toHaveLength(2);
  });
});
