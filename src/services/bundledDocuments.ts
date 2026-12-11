import type { DocumentChunk, NexusDocument } from "../types/nexus";
import { BUNDLED_PDF_FILES } from "../data/bundledPdfs";
import { rankChunksByVector, splitTextIntoChunks } from "../utils/ragMath";

export { BUNDLED_PDF_FILES } from "../data/bundledPdfs";

export function getBundledDocumentNames(
  uploadedDocuments: readonly Pick<NexusDocument, "name">[] = []
): string[] {
  const uploadedNames = new Set(uploadedDocuments.map((document) => document.name.toLowerCase()));
  return BUNDLED_PDF_FILES.filter((name) => !uploadedNames.has(name.toLowerCase()));
}

export function getAvailableDocumentCount(
  uploadedDocuments: readonly Pick<NexusDocument, "name">[] = []
): number {
  return new Set([
    ...BUNDLED_PDF_FILES.map((name) => name.toLowerCase()),
    ...uploadedDocuments.map((document) => document.name.toLowerCase()),
  ]).size;
}

export interface BundledDocumentCorpus {
  documents: NexusDocument[];
  chunks: DocumentChunk[];
}

const corpusCache = new Map<string, Promise<BundledDocumentCorpus>>();

async function buildBundledDocumentCorpus(
  chunkSize: number,
  chunkOverlap: number
): Promise<BundledDocumentCorpus> {
  const { extractPdfTextInBrowser } = await import("./pdfTextExtractor");
  const documents: NexusDocument[] = [];
  const chunks: DocumentChunk[] = [];
  const createdAt = new Date().toISOString();

  for (const fileName of BUNDLED_PDF_FILES) {
    const response = await fetch(`/documents/${encodeURIComponent(fileName)}`);
    if (!response.ok) {
      throw new Error(`Could not load shared PDF "${fileName}" (HTTP ${response.status}).`);
    }

    const file = new File([await response.arrayBuffer()], fileName, {
      type: "application/pdf",
    });
    const extracted = await extractPdfTextInBrowser(file);
    if (!extracted) {
      throw new Error(`Shared PDF "${fileName}" has no searchable text and needs OCR.`);
    }

    const drafts = splitTextIntoChunks(extracted.text, chunkSize, chunkOverlap);
    if (drafts.length === 0) {
      throw new Error(`No readable passages were extracted from shared PDF "${fileName}".`);
    }

    const documentId = `shared_${fileName.toLowerCase().replace(/[^a-z0-9]+/g, "_")}`;
    documents.push({
      id: documentId,
      ownerId: "public",
      name: fileName,
      fileType: "PDF",
      sizeBytes: file.size,
      chunkCount: drafts.length,
      storagePath: `/documents/${fileName}`,
      knowledgeBaseId: "",
      status: "indexed",
      preview: extracted.text.replace(/\s+/g, " ").slice(0, 360),
      createdAt,
      updatedAt: createdAt,
    });

    chunks.push(
      ...drafts.map((draft) => ({
        ...draft,
        id: `${documentId}_c${draft.chunkIndex}`,
        ownerId: "public",
        documentId,
        documentName: fileName,
        knowledgeBaseId: "",
        embedding: [],
        createdAt,
      }))
    );
  }

  return { documents, chunks };
}

export function getBundledDocumentCorpus(
  chunkSize = 1000,
  chunkOverlap = 180
): Promise<BundledDocumentCorpus> {
  const cacheKey = `${chunkSize}:${chunkOverlap}`;
  const cached = corpusCache.get(cacheKey);
  if (cached) return cached;

  const pending = buildBundledDocumentCorpus(chunkSize, chunkOverlap);
  corpusCache.set(cacheKey, pending);
  return pending.catch((error: unknown) => {
    corpusCache.delete(cacheKey);
    throw error;
  });
}

export function hasRelevantBundledPassage(
  query: string,
  chunks: DocumentChunk[],
  threshold = 0.3
): boolean {
  if (!query.trim() || chunks.length === 0) return false;
  const [bestHit] = rankChunksByVector({
    query,
    queryEmbedding: [],
    chunks,
    topK: 1,
    minScore: 0.15,
    hybridSearch: true,
    reranking: false,
  });
  return (bestHit?.combinedScore ?? 0) >= threshold;
}
