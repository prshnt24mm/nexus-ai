import "dotenv/config";
import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import {
  embedTexts,
  extractDocumentText,
  generateGroundedAnswer,
  generateStudyCards,
  isGeminiConfigured,
  MAX_UPLOAD_BYTES,
  NOT_FOUND_ANSWER,
} from "../api/_lib/gemini";
import { rankChunksByVector, splitTextIntoChunks } from "../src/utils/ragMath";
import type { DocumentChunk } from "../src/types/nexus";

/**
 * Generates a valid multi-page PDF 1.4 binary buffer with real text streams.
 */
function buildRealPdfBuffer(pages: string[], splitStreams = false): Buffer {
  const objects: string[] = [];
  const addObj = (body: string): number => {
    objects.push(body);
    return objects.length;
  };

  // Reserve 1: Catalog, 2: Pages, 3: Font
  addObj("");
  addObj("");
  const fontObj = addObj("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");

  const pageIds: number[] = [];
  for (const pageText of pages) {
    const escaped = pageText
      .replace(/\\/g, "\\\\")
      .replace(/\(/g, "\\(")
      .replace(/\)/g, "\\)");
    const lines = escaped.split("\n");
    const streamLines =
      splitStreams && lines.length > 1
        ? [lines.slice(0, Math.ceil(lines.length / 2)), lines.slice(Math.ceil(lines.length / 2))]
        : [lines];
    const contentIds = streamLines.map((part, streamIndex) => {
      const ops = [
        "BT",
        "/F1 12 Tf",
        `50 ${740 - streamIndex * 36} Td`,
        ...part.map((line, i) => (i === 0 ? `(${line}) Tj` : `0 -18 Td (${line}) Tj`)),
        "ET",
      ].join("\n");
      return addObj(
        `<< /Length ${Buffer.byteLength(ops, "latin1")} >>\nstream\n${ops}\nendstream`
      );
    });
    const pageId = addObj(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 ${fontObj} 0 R >> >> /Contents ${
        contentIds.length === 1
          ? `${contentIds[0]} 0 R`
          : `[${contentIds.map((id) => `${id} 0 R`).join(" ")}]`
      } >>`
    );
    pageIds.push(pageId);
  }

  objects[0] = "<< /Type /Catalog /Pages 2 0 R >>";
  objects[1] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pageIds.length} >>`;

  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [0];
  for (let i = 0; i < objects.length; i++) {
    offsets.push(Buffer.byteLength(pdf, "latin1"));
    pdf += `${i + 1} 0 obj\n${objects[i]}\nendobj\n`;
  }
  const xrefPos = Buffer.byteLength(pdf, "latin1");
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF`;
  return Buffer.from(pdf, "latin1");
}

/**
 * Generates a valid OOXML .docx buffer readable by mammoth.
 */
async function buildRealDocxBuffer(paragraphs: string[]): Promise<Buffer> {
  const zip = new JSZip();
  zip.file(
    "[Content_Types].xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`
  );
  zip.file(
    "_rels/.rels",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`
  );
  const bodyXml = paragraphs
    .map((p) => `<w:p><w:r><w:t>${p.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</w:t></w:r></w:p>`)
    .join("");
  zip.file(
    "word/document.xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>${bodyXml}</w:body>
</w:document>`
  );
  return zip.generateAsync({ type: "nodebuffer" });
}

const RAG_TEST_DOC_TXT = [
  "NEXUS is an AI-powered document question-answering application.",
  "RAG stands for Retrieval-Augmented Generation.",
  "RAG has three main stages: retrieval, augmentation and generation.",
  "The embedding model converts text into numerical vectors.",
  "The vector database stores and searches those vectors.",
  "Gemini generates the final response using retrieved context.",
].join("\n");

const DOCX_PARAGRAPHS = [
  "Operating Systems Architecture Overview",
  "Banker's Algorithm prevents deadlock by checking whether granting a resource request leaves the system in a safe state.",
  "A safe sequence guarantees every active process can acquire its maximum needed resources and finish cleanly.",
];

const PDF_PAGES = [
  "Database Normalization Guide - Page 1\nBoyce-Codd Normal Form (BCNF) is a stronger version of Third Normal Form.\nA relation is in BCNF if every non-trivial functional dependency X -> Y has X as a superkey.",
  "Database Normalization Guide - Page 2\nThird Normal Form (3NF) removes transitive dependencies so non-prime attributes depend only on candidate keys.\nDecomposing tables into BCNF eliminates update, insertion, and deletion anomalies.",
];

const MD_CONTENT = [
  "# Unsupervised Clustering Notes",
  "K-means clustering partitions data points into k distinct clusters by minimizing within-cluster variance around centroids.",
  "DBSCAN identifies dense clusters of arbitrary shape and labels sparse isolated points as noise.",
].join("\n\n");

describe("Document Extraction Validation (Corrupted, Empty, Valid DOCX/TXT/MD/CSV)", () => {
  it("extracts real text from TXT, MD, CSV, and valid DOCX files", async () => {
    const txt = await extractDocumentText({
      fileName: "RAG_Test_Document.txt",
      fileType: "TXT",
      rawText: RAG_TEST_DOC_TXT,
    });
    expect(txt.text).toContain("Retrieval-Augmented Generation");
    expect(txt.pageCount).toBe(0);

    const md = await extractDocumentText({
      fileName: "clustering.md",
      fileType: "MD",
      rawText: MD_CONTENT,
    });
    expect(md.text).toContain("K-means clustering");

    const csv = await extractDocumentText({
      fileName: "metrics.csv",
      fileType: "CSV",
      rawText: "model,dimensions\ngemini-embedding-2,3072",
    });
    expect(csv.text).toContain("gemini-embedding-2");

    const docxBuf = await buildRealDocxBuffer(DOCX_PARAGRAPHS);
    const docx = await extractDocumentText({
      fileName: "OS-Banker.docx",
      fileType: "DOCX",
      base64Data: docxBuf.toString("base64"),
    });
    expect(docx.text).toContain("Banker's Algorithm prevents deadlock");
    expect(docx.text).toContain("safe sequence");
    expect(docx.pageCount).toBe(0);
  });

  it("rejects empty files, corrupted PDFs, and corrupted DOCX files with ClientInputError (400)", async () => {
    await expect(
      extractDocumentText({ fileName: "empty.txt", fileType: "TXT", rawText: "   " })
    ).rejects.toThrow(/empty/i);

    await expect(
      extractDocumentText({
        fileName: "broken.pdf",
        fileType: "PDF",
        base64Data: Buffer.from("NOT_A_PDF_HEADER_DATA").toString("base64"),
      })
    ).rejects.toThrow(/not a valid PDF/i);

    await expect(
      extractDocumentText({
        fileName: "malformed.pdf",
        fileType: "PDF",
        base64Data: Buffer.from("%PDF-1.4\nnot a valid PDF structure").toString("base64"),
      })
    ).rejects.toThrow(/Could not parse PDF/i);

    await expect(
      extractDocumentText({
        fileName: "broken.docx",
        fileType: "DOCX",
        base64Data: Buffer.from("NOT_A_ZIP_DOCX").toString("base64"),
      })
    ).rejects.toThrow(/not a valid DOCX/i);

    await expect(
      extractDocumentText({
        fileName: "oversized.pdf",
        fileType: "PDF",
        base64Data: Buffer.alloc(MAX_UPLOAD_BYTES + 1).toString("base64"),
      })
    ).rejects.toThrow(/3 MB upload limit/i);
  });

  it("extracts page citations from the PDF page tree, not content-stream count", async () => {
    const pdf = buildRealPdfBuffer(
      ["Page one primary stream\nPage one secondary stream"],
      true
    );
    const extracted = await extractDocumentText({
      fileName: "multi-stream.pdf",
      fileType: "PDF",
      base64Data: pdf.toString("base64"),
    });
    const chunks = splitTextIntoChunks(extracted.text, 500, 40);

    expect(extracted.pageCount).toBe(1);
    expect(extracted.text).toContain("Page one primary stream");
    expect(extracted.text).toContain("Page one secondary stream");
    expect(chunks.length).toBeGreaterThan(0);
    expect(chunks.every((chunk) => chunk.pageNumber === 1)).toBe(true);
  });

  it("preserves exact page numbers after blank leading PDF pages", async () => {
    const pdf = buildRealPdfBuffer(["", "Page two has readable content for citation mapping."]);
    const extracted = await extractDocumentText({
      fileName: "blank-first-page.pdf",
      fileType: "PDF",
      base64Data: pdf.toString("base64"),
    });
    const chunks = splitTextIntoChunks(extracted.text, 500, 40);

    expect(extracted.pageCount).toBe(2);
    expect(chunks.length).toBeGreaterThan(0);
    expect(chunks.every((chunk) => chunk.pageNumber === 2)).toBe(true);
  });
});

describe.skipIf(
  !isGeminiConfigured() || process.env.RUN_LIVE_GEMINI_TESTS !== "true"
)(
  "Live End-to-End Gemini RAG Pipeline (PDF + DOCX + TXT + MD + Citations + Not-Found)",
  () => {
    const indexedChunks: DocumentChunk[] = [];
    let embeddingDims = 0;

    async function ingestDoc(docId: string, name: string, extractedText: string) {
      const drafts = splitTextIntoChunks(extractedText, 600, 80);
      const embedRes = await embedTexts(drafts.map((d) => d.text));
      embeddingDims = embedRes.dimensions;
      expect(embedRes.embeddings.length).toBe(drafts.length);
      expect(embedRes.dimensions).toBeGreaterThan(200);

      drafts.forEach((d, idx) => {
        indexedChunks.push({
          id: `${docId}_c${idx}`,
          ownerId: "guest_e2e",
          documentId: docId,
          documentName: name,
          knowledgeBaseId: "kb_e2e",
          chunkIndex: d.chunkIndex,
          pageNumber: d.pageNumber,
          topic: d.topic,
          text: d.text,
          embedding: embedRes.embeddings[idx],
          tokenEstimate: d.tokenEstimate,
          createdAt: new Date().toISOString(),
        });
      });
    }

    async function askIndexed(
      question: string,
      history: Array<{ role: "user" | "assistant"; content: string }> = [],
      topK = 5
    ) {
      const { embeddings } = await embedTexts([question]);
      const hits = rankChunksByVector({
        query: question,
        queryEmbedding: embeddings[0],
        chunks: indexedChunks,
        topK,
        minScore: 0.3,
        hybridSearch: true,
        reranking: true,
      });
      const res = await generateGroundedAnswer({
        question,
        hits,
        strictGrounding: true,
        longContext: true,
        citationsEnabled: true,
        history,
      });
      const usedSet = new Set(res.usedCitationNumbers);
      const verifiedHits = res.notFound
        ? []
        : usedSet.size > 0
        ? hits.filter((h) => usedSet.has(h.citationNumber))
        : hits;
      return { res, hits, verifiedHits };
    }

    it(
      "extracts real multi-page PDF, DOCX, TXT, and MD, chunks, and generates real Gemini embeddings",
      async () => {
        const pdfBuf = buildRealPdfBuffer(PDF_PAGES);
        const pdfExtracted = await extractDocumentText({
          fileName: "DBMS-Normalization.pdf",
          fileType: "PDF",
          base64Data: pdfBuf.toString("base64"),
        });
        expect(pdfExtracted.text).toContain("Boyce-Codd Normal Form");
        expect(pdfExtracted.text).toContain("Third Normal Form");
        expect(pdfExtracted.pageCount).toBe(2);

        const docxBuf = await buildRealDocxBuffer(DOCX_PARAGRAPHS);
        const docxExtracted = await extractDocumentText({
          fileName: "OS-Banker.docx",
          fileType: "DOCX",
          base64Data: docxBuf.toString("base64"),
        });

        await ingestDoc("doc_rag_txt", "RAG_Test_Document.txt", RAG_TEST_DOC_TXT);
        await ingestDoc("doc_dbms_pdf", "DBMS-Normalization.pdf", pdfExtracted.text);
        await ingestDoc("doc_os_docx", "OS-Banker.docx", docxExtracted.text);
        await ingestDoc("doc_cl_md", "Clustering-Notes.md", MD_CONTENT);

        expect(indexedChunks.length).toBeGreaterThanOrEqual(5);
        expect(embeddingDims).toBeGreaterThan(200);
        const pdfChunks = indexedChunks.filter((c) => c.documentId === "doc_dbms_pdf");
        expect(pdfChunks.some((c) => c.pageNumber === 1)).toBe(true);
        expect(pdfChunks.some((c) => c.pageNumber === 2)).toBe(true);
      },
      45000
    );

    it(
      "answers Questions 1-5 on RAG_Test_Document.txt accurately with real citations and returns Not-Found with ZERO citations on Question 6",
      async () => {
        const q1 = await askIndexed("What does RAG stand for?");
        expect(q1.res.notFound).toBe(false);
        expect(q1.res.answer.toLowerCase()).toContain("retrieval-augmented generation");
        expect(q1.verifiedHits.some((h) => h.documentName === "RAG_Test_Document.txt")).toBe(true);

        const q2 = await askIndexed("What are the three main stages of RAG?");
        expect(q2.res.notFound).toBe(false);
        expect(q2.res.answer.toLowerCase()).toContain("retrieval");
        expect(q2.res.answer.toLowerCase()).toContain("augmentation");
        expect(q2.res.answer.toLowerCase()).toContain("generation");
        expect(q2.verifiedHits.some((h) => h.documentName === "RAG_Test_Document.txt")).toBe(true);

        const q3 = await askIndexed("What is the role of the embedding model?");
        expect(q3.res.notFound).toBe(false);
        expect(q3.res.answer.toLowerCase()).toContain("vector");
        expect(q3.verifiedHits.length).toBeGreaterThan(0);

        const q4 = await askIndexed("What does the vector database do?");
        expect(q4.res.notFound).toBe(false);
        expect(q4.res.answer.toLowerCase()).toMatch(/store|search/);

        const q5 = await askIndexed("Which model generates the final response?");
        expect(q5.res.notFound).toBe(false);
        expect(q5.res.answer.toLowerCase()).toContain("gemini");

        const q6 = await askIndexed(
          "What is the capital city of Mars and what recipe does the Martian chef use for lasagna?"
        );
        expect(q6.res.notFound).toBe(true);
        expect(q6.res.answer).toBe(NOT_FOUND_ANSWER);
        expect(q6.res.usedCitationNumbers).toEqual([]);
        expect(q6.verifiedHits).toEqual([]);
      },
      90000
    );

    it(
      "answers questions from PDF, DOCX, MD, multi-document synthesis, comparison, paraphrase, and follow-up turns",
      async () => {
        // PDF question
        const pdfQ = await askIndexed("When is a relation in BCNF according to the DBMS guide?");
        expect(pdfQ.res.notFound).toBe(false);
        expect(pdfQ.res.answer.toLowerCase()).toContain("superkey");
        expect(pdfQ.verifiedHits.some((h) => h.documentName === "DBMS-Normalization.pdf")).toBe(true);

        // DOCX question
        const docxQ = await askIndexed("How does Banker's Algorithm prevent deadlock?");
        expect(docxQ.res.notFound).toBe(false);
        expect(docxQ.res.answer.toLowerCase()).toContain("safe state");
        expect(docxQ.verifiedHits.some((h) => h.documentName === "OS-Banker.docx")).toBe(true);

        // Multi-document comparison (MD + DOCX)
        const multiQ = await askIndexed(
          "Compare how K-means clustering works versus how Banker's Algorithm prevents deadlock.",
          [],
          6
        );
        expect(multiQ.res.notFound).toBe(false);
        expect(multiQ.res.answer.toLowerCase()).toContain("k-means");
        expect(multiQ.res.answer.toLowerCase()).toContain("safe state");
        const docNames = new Set(multiQ.verifiedHits.map((h) => h.documentName));
        expect(docNames.size).toBeGreaterThanOrEqual(2);

        // Paraphrased question (different wording from original text)
        const paraQ = await askIndexed(
          "Which clustering technique finds irregular dense groups and treats lonely points as outliers?"
        );
        expect(paraQ.res.notFound).toBe(false);
        expect(paraQ.res.answer.toLowerCase()).toContain("dbscan");

        // Follow-up using previous conversation history
        const followUpQ = await askIndexed(
          "What does a safe sequence guarantee in that algorithm?",
          [
            { role: "user", content: "How does Banker's Algorithm prevent deadlock?" },
            { role: "assistant", content: docxQ.res.answer },
          ]
        );
        expect(followUpQ.res.notFound).toBe(false);
        expect(followUpQ.res.answer.toLowerCase()).toMatch(/maximum|finish|process/);
      },
      90000
    );

    it(
      "handles summary, definition, very long question (>600 chars), consistency check, study cards, and post-deletion re-query",
      async () => {
        // Document summary
        const summaryQ = await askIndexed(
          "Summarize the main points of the Database Normalization Guide PDF."
        );
        expect(summaryQ.res.notFound).toBe(false);
        expect(summaryQ.res.answer.toLowerCase()).toMatch(/bcnf|3nf|third normal form|normalization/);
        expect(summaryQ.verifiedHits.some((h) => h.documentName === "DBMS-Normalization.pdf")).toBe(
          true
        );

        // Very long question (>600 chars)
        const longQuestion =
          "I am reviewing my distributed systems and database engineering lecture notes in detail, and I want to double-check a specific foundational concept from the Database Normalization Guide before my exam. " +
          "Specifically, considering functional dependencies, candidate keys, transitive dependencies, update anomalies, insertion anomalies, and deletion anomalies discussed across the guide, " +
          "could you please explain precisely what Third Normal Form (3NF) removes so that non-prime attributes depend only on candidate keys, and cite the exact passage from the uploaded PDF? " +
          "Please rely strictly on the uploaded material without introducing external textbook examples.";
        expect(longQuestion.length).toBeGreaterThan(600);
        const longQ = await askIndexed(longQuestion);
        expect(longQ.res.notFound).toBe(false);
        expect(longQ.res.answer.toLowerCase()).toContain("transitive");

        // Consistency check: same question asked twice yields consistent core answer
        const c1 = await askIndexed("What does RAG stand for?");
        const c2 = await askIndexed("What does RAG stand for?");
        expect(c1.res.answer.toLowerCase()).toContain("retrieval-augmented generation");
        expect(c2.res.answer.toLowerCase()).toContain("retrieval-augmented generation");

        // Study Assistant cards
        const cards = await generateStudyCards({
          passages: indexedChunks.slice(0, 4).map((c) => ({
            documentName: c.documentName,
            pageNumber: c.pageNumber,
            text: c.text,
          })),
          count: 3,
        });
        expect(cards.length).toBeGreaterThanOrEqual(3);
        expect(cards[0].question.length).toBeGreaterThan(5);
        expect(cards[0].answer.length).toBeGreaterThan(2);
        expect(cards[0].options && cards[0].options.length).toBeGreaterThanOrEqual(2);

        // Verify deletion cleanup removes chunks so deleted doc can no longer be answered
        const beforeCount = indexedChunks.length;
        for (let i = indexedChunks.length - 1; i >= 0; i--) {
          if (indexedChunks[i].documentId === "doc_cl_md") {
            indexedChunks.splice(i, 1);
          }
        }
        expect(indexedChunks.length).toBeLessThan(beforeCount);
        expect(indexedChunks.some((c) => c.documentName === "Clustering-Notes.md")).toBe(false);

        const afterDeleteQ = await askIndexed(
          "Which clustering technique labels sparse isolated points as noise in DBSCAN?"
        );
        expect(afterDeleteQ.res.notFound).toBe(true);
        expect(afterDeleteQ.res.answer).toBe(NOT_FOUND_ANSWER);
        expect(afterDeleteQ.verifiedHits).toEqual([]);
      },
      90000
    );
  }
);

