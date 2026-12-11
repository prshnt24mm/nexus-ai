import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import {
  cosineSimilarity,
  MAX_FILE_SIZE_BYTES,
  MAX_PDF_FILE_SIZE_BYTES,
  detectFileType,
  formatBytes,
  rankChunksByVector,
  resolveDuplicateFileName,
  splitTextIntoChunks,
  validateUploadFile,
} from "../src/utils/ragMath";
import type { DocumentChunk } from "../src/types/nexus";
import { createEmptyGuestWorkspace, loadGuestWorkspace, saveGuestWorkspace } from "../src/utils/guestStore";
import { processUserQuery } from "../src/utils/queryProcessor";

describe("Advanced Chat Routing", () => {
  it("routes greetings and Hinglish naturally without document retrieval", () => {
    expect(processUserQuery({ question: "hi" }).intent).toBe("general_chat");
    expect(processUserQuery({ question: "kya haal hai" }).intent).toBe("general_chat");
    expect(processUserQuery({ question: "how are you?" }).intent).toBe("general_chat");
  });

  it("keeps greeting-led response-format requests in direct chat unless they reference documents", () => {
    expect(
      processUserQuery({ question: "Hi! Reply with exactly: NEXUS live chat OK." }).intent
    ).toBe("general_chat");
    expect(
      processUserQuery({ question: "Hi! Reply with only the answer from my PDF." }).intent
    ).not.toBe("general_chat");
  });

  it("routes coding, writing and MCQ requests to direct AI modes", () => {
    expect(processUserQuery({ question: "Write a React counter component" }).intent).toBe("coding");
    expect(processUserQuery({ question: "Rewrite this email professionally" }).intent).toBe("writing");
    expect(processUserQuery({ question: "Generate 10 MCQs" }).intent).toBe("mcq");
  });

  it("keeps document-specific summaries and page questions in RAG routing", () => {
    expect(processUserQuery({ question: "Summarize my PDF" }).intent).toBe("summary");
    expect(processUserQuery({ question: "What does page 5 of my document say?" }).intent).toBe("factual");
  });

  it("resolves short follow-up references from recent conversation", () => {
    const processed = processUserQuery({
      question: "isko aur easy kar do",
      history: [
        { role: "user", content: "Explain machine learning" },
        { role: "assistant", content: "Machine learning is a way for computers to learn patterns from data." },
      ],
    });
    expect(processed.isFollowUp).toBe(true);
    expect(processed.processedQuery).toContain("machine learning");
  });
});

describe("Document Validation & Duplicate Handling", () => {
  it("keeps base64 request bodies for maximum-size uploads below Vercel's body limit", () => {
    const base64Overhead = Math.ceil(MAX_FILE_SIZE_BYTES / 3) * 4;
    const jsonMetadataOverhead = 2048;
    expect(base64Overhead + jsonMetadataOverhead).toBeLessThan(4.5 * 1024 * 1024);
  });
  it("accepts searchable PDFs up to 25 MiB and other supported files up to 3 MiB", () => {
    expect(validateUploadFile({ name: "max-size.pdf", size: MAX_PDF_FILE_SIZE_BYTES }).valid).toBe(true);
    expect(validateUploadFile({ name: "max-size.docx", size: MAX_FILE_SIZE_BYTES }).valid).toBe(true);
    expect(validateUploadFile({ name: "report.pdf", size: 2048 })).toEqual({
      valid: true,
      fileType: "PDF",
    });
    expect(validateUploadFile({ name: "notes.docx", size: 4096 })).toEqual({
      valid: true,
      fileType: "DOCX",
    });
    expect(validateUploadFile({ name: "readme.md", size: 512 })).toEqual({
      valid: true,
      fileType: "MD",
    });
    expect(validateUploadFile({ name: "dataset.csv", size: 1024 })).toEqual({
      valid: true,
      fileType: "CSV",
    });
    expect(validateUploadFile({ name: "plain.txt", size: 256 })).toEqual({
      valid: true,
      fileType: "TXT",
    });
  });

  it("rejects unsupported formats (exe, zip, pptx, xlsx), empty files, and files over their size limit", () => {
    expect(validateUploadFile({ name: "malware.exe", size: 100 }).valid).toBe(false);
    expect(validateUploadFile({ name: "slides.pptx", size: 2048 }).valid).toBe(false);
    expect(validateUploadFile({ name: "sheet.xlsx", size: 2048 }).valid).toBe(false);
    expect(validateUploadFile({ name: "empty.pdf", size: 0 }).valid).toBe(false);
    expect(
      validateUploadFile({ name: "huge.pdf", size: MAX_PDF_FILE_SIZE_BYTES + 1 }).valid
    ).toBe(false);
    expect(
      validateUploadFile({ name: "huge.docx", size: MAX_FILE_SIZE_BYTES + 1 }).valid
    ).toBe(false);
    expect(detectFileType("archive.zip")).toBeNull();
  });

  it("resolves duplicate filenames cleanly with incremental version suffixes", () => {
    expect(resolveDuplicateFileName(["notes.pdf"], "notes.pdf")).toEqual({
      resolvedName: "notes (2).pdf",
      wasDuplicate: true,
    });
    expect(resolveDuplicateFileName(["notes.pdf", "notes (2).pdf"], "notes.pdf")).toEqual({
      resolvedName: "notes (3).pdf",
      wasDuplicate: true,
    });
    expect(resolveDuplicateFileName(["other.pdf"], "notes.pdf")).toEqual({
      resolvedName: "notes.pdf",
      wasDuplicate: false,
    });
  });
});

describe("Text Chunking & Page Tracking", () => {
  it("tracks explicit page markers and configurable chunk size/overlap", () => {
    const sample = [
      "Introduction\n\nFirebase Firestore provides real-time cloud document storage.",
      "Vector Search\n\nGemini embeddings map passages into semantic space for retrieval.",
    ].join("\f");

    const chunks = splitTextIntoChunks(sample, 400, 60);
    expect(chunks.length).toBeGreaterThanOrEqual(2);
    expect(chunks[0].pageNumber).toBe(1);
    expect(chunks[chunks.length - 1].pageNumber).toBe(2);
    expect(chunks[0].tokenEstimate).toBeGreaterThan(0);
  });

  it("parses explicit --- Page N --- markers without off-by-one page shifts", () => {
    const sample = [
      "--- Page 1 ---",
      "# Quantum Ledger",
      "Block finality is strictly 420 milliseconds.",
      "",
      "--- Page 2 ---",
      "## Treasury",
      "Validators must stake 50,000 QLT tokens.",
    ].join("\n");

    const chunks = splitTextIntoChunks(sample, 800, 120);
    expect(chunks.length).toBe(2);
    expect(chunks[0].pageNumber).toBe(1);
    expect(chunks[1].pageNumber).toBe(2);
  });

  it("does not invent page numbers for page-less text", () => {
    const chunks = splitTextIntoChunks(
      "A page-less note contains enough useful material to create a grounded retrieval chunk."
    );
    expect(chunks.length).toBeGreaterThan(0);
    expect(chunks.every((chunk) => chunk.pageNumber === 0)).toBe(true);
  });

  it("preserves page numbers when a form-feed marks a blank first page", () => {
    const chunks = splitTextIntoChunks("\fPage two content follows the blank first page.");
    expect(chunks).toHaveLength(1);
    expect(chunks[0].pageNumber).toBe(2);
  });

  it("returns empty array for whitespace-only input", () => {
    expect(splitTextIntoChunks("   \n\n  ")).toEqual([]);
  });
});

describe("Cosine Similarity & Hybrid Vector Retrieval", () => {
  it("does not fail open for empty or missing collection document scopes", () => {
    const chunks: DocumentChunk[] = [
      {
        id: "c1",
        ownerId: "u1",
        documentId: "d1",
        documentName: "one.pdf",
        knowledgeBaseId: "",
        chunkIndex: 0,
        pageNumber: 1,
        topic: "One",
        text: "One",
        embedding: [1, 0],
        tokenEstimate: 1,
        createdAt: new Date().toISOString(),
      },
    ];
    const hits = rankChunksByVector({
      query: "One",
      queryEmbedding: [1, 0],
      chunks,
      topK: 5,
      minScore: 0,
      hybridSearch: true,
      reranking: false,
      allowedDocumentIds: [],
    });
    expect(hits).toEqual([]);
  });
  it("computes accurate cosine similarity", () => {
    expect(cosineSimilarity([1, 0, 0], [1, 0, 0])).toBeCloseTo(1, 5);
    expect(cosineSimilarity([1, 0, 0], [0, 1, 0])).toBeCloseTo(0, 5);
    expect(cosineSimilarity([0, 0], [1, 1])).toBe(0);
  });

  it("ranks the closest vector chunk highest, respects topK/minScore, and assigns 1-based citations", () => {
    const chunks: DocumentChunk[] = [
      {
        id: "c1",
        ownerId: "u1",
        documentId: "d1",
        documentName: "firebase-guide.pdf",
        knowledgeBaseId: "kb1",
        chunkIndex: 0,
        pageNumber: 2,
        topic: "Firestore Security Rules",
        text: "Firestore security rules isolate every user collection by request.auth.uid.",
        embedding: [0.98, 0.12, 0.05],
        tokenEstimate: 18,
        createdAt: "2026-01-01T00:00:00Z",
      },
      {
        id: "c2",
        ownerId: "u1",
        documentId: "d2",
        documentName: "cooking.txt",
        knowledgeBaseId: "kb1",
        chunkIndex: 0,
        pageNumber: 1,
        topic: "Pasta Recipe",
        text: "Boil salted water for ten minutes before adding spaghetti.",
        embedding: [0.05, 0.99, 0.1],
        tokenEstimate: 14,
        createdAt: "2026-01-01T00:00:00Z",
      },
    ];

    const hits = rankChunksByVector({
      query: "How do Firestore security rules isolate user data?",
      queryEmbedding: [0.99, 0.1, 0.02],
      chunks,
      topK: 3,
      minScore: 0.3,
      hybridSearch: true,
      reranking: true,
      knowledgeBaseId: "kb1",
    });

    expect(hits.length).toBe(1);
    expect(hits[0].citationNumber).toBe(1);
    expect(hits[0].documentName).toBe("firebase-guide.pdf");
    expect(hits[0].pageNumber).toBe(2);
    expect(hits[0].combinedScore).toBeGreaterThan(0.8);
  });

  it("does not display legacy estimated pages from non-PDF chunks", () => {
    const [hit] = rankChunksByVector({
      query: "pasta recipe",
      queryEmbedding: [0.05, 0.99, 0.1],
      chunks: [
        {
          id: "legacy-text",
          ownerId: "u1",
          documentId: "text1",
          documentName: "cooking.txt",
          knowledgeBaseId: "",
          chunkIndex: 0,
          pageNumber: 3,
          topic: "Pasta Recipe",
          text: "Boil salted water before adding spaghetti.",
          embedding: [0.05, 0.99, 0.1],
          tokenEstimate: 10,
          createdAt: new Date().toISOString(),
        },
      ],
      topK: 1,
      minScore: 0,
      hybridSearch: false,
      reranking: false,
    });

    expect(hit.pageNumber).toBe(0);
  });

  it("formats human-readable byte sizes", () => {
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(2048)).toBe("2.0 KB");
    expect(formatBytes(2 * 1024 * 1024)).toBe("2.00 MB");
  });
});

describe("Guest Data Isolation & Clean Empty Initial State", () => {
  it("starts guest workspaces with zero fake documents, citations, logs, or team members", () => {
    const empty = createEmptyGuestWorkspace("guest_alpha1234");
    expect(empty.documents).toEqual([]);
    expect(empty.chunks).toEqual([]);
    expect(empty.citations).toEqual([]);
    expect(empty.queryLogs).toEqual([]);
    expect(empty.teamMembers).toEqual([]);
    expect(empty.studyDecks).toEqual([]);
    expect(empty.collections).toEqual([]);
  });

  it("isolates guest A's documents and settings from guest B", () => {
    const memStore = new Map<string, string>();
    const prevWindow = globalThis.window;
    Object.defineProperty(globalThis, "window", {
      value: {
        localStorage: {
          getItem: (k: string) => memStore.get(k) ?? null,
          setItem: (k: string, v: string) => memStore.set(k, v),
        },
      },
      configurable: true,
    });

    try {
      const snapA = createEmptyGuestWorkspace("guest_user_aaaa");
      snapA.documents.push({
        id: "doc_secret_a",
        ownerId: "guest_user_aaaa",
        name: "Private-A.txt",
        fileType: "TXT",
        sizeBytes: 120,
        chunkCount: 1,
        storagePath: "local://indexed",
        knowledgeBaseId: "",
        status: "indexed",
        preview: "Confidential content A",
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
      snapA.profile.settings.topK = 9;
      snapA.profile.settings.chunkSize = 1100;
      saveGuestWorkspace(snapA);

      const reloadedA = loadGuestWorkspace("guest_user_aaaa");
      expect(reloadedA.documents.length).toBe(1);
      expect(reloadedA.documents[0].name).toBe("Private-A.txt");
      expect(reloadedA.profile.settings.topK).toBe(9);
      expect(reloadedA.profile.settings.chunkSize).toBe(1100);

      const reloadedB = loadGuestWorkspace("guest_user_bbbb");
      expect(reloadedB.documents).toEqual([]);
      expect(reloadedB.profile.settings.topK).toBe(5);
    } finally {
      Object.defineProperty(globalThis, "window", { value: prevWindow, configurable: true });
    }
  });
});

describe("Security Rules & Secret Hygiene Invariants", () => {
  it("enforces per-user authentication and default deny in firestore.rules", () => {
    const rules = fs.readFileSync(path.resolve(process.cwd(), "firestore.rules"), "utf8");
    expect(rules).toContain("rules_version = '2'");
    expect(rules).toContain("request.auth != null");
    expect(rules).toContain("request.auth.uid == userId");
    expect(rules).toContain("allow read, write: if false");
  });

  it("keeps .env.example credentials blank and server-side", () => {
    const envExample = fs.readFileSync(path.resolve(process.cwd(), ".env.example"), "utf8");
    expect(envExample).not.toMatch(/AIza[0-9A-Za-z_-]{30,}/);
    expect(envExample).toContain("GEMINI_API_KEY=");
    expect(envExample).not.toMatch(/OPENAI_/);
    expect(envExample.split(/\r?\n/).filter(Boolean).every((line) => /^[A-Z0-9_]+=$/.test(line))).toBe(
      true
    );
  });
});
