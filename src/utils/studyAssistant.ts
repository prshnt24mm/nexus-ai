import type { DocumentChunk } from "../types/nexus";
import { hasSourcePage } from "./ragMath";

export interface StudyPassage {
  documentName: string;
  pageNumber: number;
  text: string;
}

export function selectStudyPassages(
  chunks: readonly DocumentChunk[],
  maxPassages = 12
): StudyPassage[] {
  const limit = Math.max(0, Math.floor(maxPassages));
  if (limit === 0) return [];

  const chunksByDocument = new Map<string, DocumentChunk[]>();
  for (const chunk of chunks) {
    const documentChunks = chunksByDocument.get(chunk.documentId) ?? [];
    documentChunks.push(chunk);
    chunksByDocument.set(chunk.documentId, documentChunks);
  }

  const groups = Array.from(chunksByDocument.values()).map((documentChunks) =>
    documentChunks.sort((a, b) => a.chunkIndex - b.chunkIndex)
  );
  const passages: StudyPassage[] = [];

  for (let sampleRound = 0; sampleRound < 3 && passages.length < limit; sampleRound++) {
    for (const documentChunks of groups) {
      if (passages.length >= limit) break;
      const sampleCount = Math.min(3, documentChunks.length);
      if (sampleRound >= sampleCount) continue;

      const chunkIndex =
        sampleCount === 1
          ? 0
          : Math.round((sampleRound * (documentChunks.length - 1)) / (sampleCount - 1));
      const chunk = documentChunks[chunkIndex];
      passages.push({
        documentName: chunk.documentName,
        pageNumber: hasSourcePage(chunk.documentName, chunk.pageNumber) ? chunk.pageNumber : 0,
        text: chunk.text,
      });
    }
  }

  return passages;
}
