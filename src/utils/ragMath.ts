import type {
  DocumentChunk,
  RagQuestionIntent,
  RetrievalHit,
  SupportedFileType,
} from "../types/nexus";

export const MAX_FILE_SIZE_BYTES = 3 * 1024 * 1024; // Leaves headroom for base64 JSON under Vercel's request limit
export const MAX_PDF_FILE_SIZE_BYTES = 25 * 1024 * 1024;

export function hasSourcePage(documentName: string, pageNumber: number): boolean {
  return pageNumber > 0 && /\.pdf$/i.test(documentName);
}

const STOP_WORDS = new Set([
  "the", "and", "what", "how", "are", "for", "with", "this", "that", "from",
  "explain", "about", "does", "why", "when", "which", "can", "you", "give",
  "tell", "define", "was", "not", "is", "of", "to", "in", "an", "at", "on",
  "it", "do", "its", "they", "them", "their", "these", "those", "been", "being",
  "have", "has", "had", "will", "would", "could", "should", "may", "might",
  "please", "very", "just", "also", "more", "some", "any", "into", "over",
  "hai", "hain", "kya", "kaise", "mein", "aur", "ke", "ki", "ka",
]);

export function detectFileType(fileName: string): SupportedFileType | null {
  const ext = fileName.split(".").pop()?.toLowerCase() ?? "";
  if (ext === "pdf") return "PDF";
  if (ext === "docx") return "DOCX";
  if (ext === "txt") return "TXT";
  if (ext === "md" || ext === "markdown") return "MD";
  if (ext === "csv") return "CSV";
  return null;
}

export function validateUploadFile(file: { name: string; size: number }): {
  valid: boolean;
  fileType?: SupportedFileType;
  error?: string;
} {
  const fileType = detectFileType(file.name);
  if (!fileType) {
    return {
      valid: false,
      error: `Unsupported file format for "${file.name}". Supported formats: PDF, DOCX, TXT, Markdown (.md), and CSV.`,
    };
  }
  if (file.size <= 0) {
    return { valid: false, error: `"${file.name}" is empty (0 bytes).` };
  }
  const maxFileSize = fileType === "PDF" ? MAX_PDF_FILE_SIZE_BYTES : MAX_FILE_SIZE_BYTES;
  if (file.size > maxFileSize) {
    return {
      valid: false,
      error: `"${file.name}" exceeds the ${fileType === "PDF" ? "25 MB PDF" : "3 MB"} upload limit (${formatBytes(file.size)}).`,
    };
  }
  return { valid: true, fileType };
}

export function resolveDuplicateFileName(existingNames: string[], fileName: string): {
  resolvedName: string;
  wasDuplicate: boolean;
} {
  const lowerSet = new Set(existingNames.map((n) => n.toLowerCase()));
  if (!lowerSet.has(fileName.toLowerCase())) {
    return { resolvedName: fileName, wasDuplicate: false };
  }
  const dotIdx = fileName.lastIndexOf(".");
  const stem = dotIdx > 0 ? fileName.slice(0, dotIdx) : fileName;
  const ext = dotIdx > 0 ? fileName.slice(dotIdx) : "";
  let counter = 2;
  while (lowerSet.has(`${stem} (${counter})${ext}`.toLowerCase())) {
    counter += 1;
  }
  return { resolvedName: `${stem} (${counter})${ext}`, wasDuplicate: true };
}

export function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.trim().length / 4));
}

export interface TextChunkDraft {
  chunkIndex: number;
  pageNumber: number;
  topic: string;
  text: string;
  tokenEstimate: number;
}

function detectHeadingLine(line: string): string | null {
  const trimmed = line.trim();
  if (!trimmed || trimmed.length > 84) return null;
  if (/^#{1,4}\s+/.test(trimmed)) {
    return trimmed.replace(/^#{1,4}\s+/, "").trim();
  }
  // Standalone short section title (no terminal period, starts uppercase or numbered section like "1. Overview")
  if (
    trimmed.length >= 4 &&
    trimmed.length <= 68 &&
    !/[.!?;,]$/.test(trimmed) &&
    /^(\d+(\.\d+)*\.?\s+)?[A-Z][A-Za-z0-9\s\-:&()/]+$/.test(trimmed)
  ) {
    return trimmed;
  }
  return null;
}

/**
 * Heading-, paragraph-, and sentence-aware chunker that tracks page markers
 * (`--- Page N ---` or form feeds) and preserves configurable chunk size & overlap
 * without breaking sentences or losing section context.
 */
export function splitTextIntoChunks(
  rawText: string,
  chunkSize = 1000,
  chunkOverlap = 180
): TextChunkDraft[] {
  const clean = rawText
    .replace(/\r\n/g, "\n")
    .replace(/^[\t\n ]+|[\t\n ]+$/g, "");
  if (!clean.trim()) return [];

  const safeSize = Math.max(250, Math.min(3000, Math.floor(chunkSize)));
  const safeOverlap = Math.max(0, Math.min(Math.floor(safeSize * 0.4), Math.floor(chunkOverlap)));

  const pageEntries: Array<{ pageNumber: number; text: string }> = [];
  const hasExplicitPageMarkers = /(?:^|\n)---\s*Page\s+\d+\s*---(?:\n|$)/i.test(clean);

  if (hasExplicitPageMarkers) {
    const markerRegex = /(?:^|\n)---\s*Page\s+(\d+)\s*---(?:\n|$)/gi;
    const matches = Array.from(clean.matchAll(markerRegex));
    if (matches.length > 0) {
      const preamble = clean.slice(0, matches[0].index ?? 0).trim();
      if (preamble) {
        pageEntries.push({ pageNumber: 1, text: preamble });
      }
      for (let mIdx = 0; mIdx < matches.length; mIdx++) {
        const match = matches[mIdx];
        const pageNum = Math.max(1, Number.parseInt(match[1], 10) || mIdx + 1);
        const start = (match.index ?? 0) + match[0].length;
        const end = mIdx + 1 < matches.length ? (matches[mIdx + 1].index ?? clean.length) : clean.length;
        const body = clean.slice(start, end).trim();
        if (body) {
          pageEntries.push({ pageNumber: pageNum, text: body });
        }
      }
    }
  } else if (clean.includes("\f")) {
    const ffParts = clean.split("\f");
    let pageCounter = 0;
    for (const part of ffParts) {
      pageCounter += 1;
      const trimmedPart = part.trim();
      if (trimmedPart) {
        pageEntries.push({ pageNumber: pageCounter, text: trimmedPart });
      }
    }
  } else {
    pageEntries.push({ pageNumber: 0, text: clean });
  }

  const hasMultiPages = pageEntries.length > 1 || (pageEntries.length === 1 && pageEntries[0].pageNumber > 0);
  const chunks: TextChunkDraft[] = [];
  let activeHeading = "";

  pageEntries.forEach((entry) => {
    const trimmedSeg = entry.text.trim();
    if (!trimmedSeg) return;

    const paragraphs = trimmedSeg
      .split(/\n{2,}/)
      .map((p) => p.trim())
      .filter(Boolean);

    const units: Array<{ text: string; heading: string }> = [];
    for (const para of paragraphs) {
      const firstLine = para.split("\n")[0] || "";
      const detected = detectHeadingLine(firstLine);
      if (detected) {
        activeHeading = detected;
      }

      if (para.length <= safeSize) {
        units.push({ text: para, heading: activeHeading });
      } else {
        const sentences = para.split(/(?<=[.!?।])\s+/);
        for (const s of sentences) {
          if (s.length <= safeSize) {
            units.push({ text: s, heading: activeHeading });
          } else {
            for (let i = 0; i < s.length; i += Math.max(1, safeSize - safeOverlap)) {
              units.push({ text: s.slice(i, i + safeSize).trim(), heading: activeHeading });
            }
          }
        }
      }
    }

    let buffer = "";
    let bufferHeading = activeHeading;

    const flushBuffer = (text: string, headingForChunk: string) => {
      const finalized = text.trim();
      if (!finalized) return;
      const estimatedPage = hasMultiPages ? Math.max(1, entry.pageNumber) : 0;
      const firstLine = finalized
        .split("\n")[0]
        .replace(/^#+\s*/, "")
        .trim();
      const topic =
        headingForChunk ||
        (firstLine.length > 0 && firstLine.length <= 72
          ? firstLine
          : finalized.split(/\s+/).slice(0, 6).join(" ").slice(0, 72));

      chunks.push({
        chunkIndex: chunks.length,
        pageNumber: estimatedPage,
        topic: topic || `Passage ${chunks.length + 1}`,
        text: finalized.slice(0, 3900),
        tokenEstimate: estimateTokens(finalized),
      });
    };

    for (const unit of units) {
      const sep = buffer ? "\n\n" : "";
      if (buffer.length + sep.length + unit.text.length <= safeSize) {
        if (!buffer) bufferHeading = unit.heading || activeHeading;
        buffer = buffer + sep + unit.text;
      } else {
        if (buffer) flushBuffer(buffer, bufferHeading);
        bufferHeading = unit.heading || activeHeading;
        if (safeOverlap > 0 && buffer) {
          // Prefer snapping overlap tail to a sentence or word boundary
          const rawStart = Math.max(0, buffer.length - safeOverlap);
          const sentenceIdx = buffer.indexOf(". ", rawStart);
          const spaceIdx = buffer.indexOf(" ", rawStart);
          const cutIdx =
            sentenceIdx > rawStart && sentenceIdx < buffer.length - 20
              ? sentenceIdx + 2
              : spaceIdx > rawStart && spaceIdx < buffer.length - 10
              ? spaceIdx + 1
              : rawStart;
          const tail = buffer.slice(cutIdx).trim();
          buffer =
            tail && tail.length + unit.text.length + 1 <= safeSize
              ? `${tail}\n${unit.text}`
              : unit.text;
        } else {
          buffer = unit.text;
        }
      }
    }
    if (buffer) flushBuffer(buffer, bufferHeading);
  });

  return chunks;
}

export function cosineSimilarity(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < len; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dot / denom;
}

export function tokenizeText(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\u0900-\u097f]+/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !STOP_WORDS.has(w));
}

/**
 * Lightweight Levenshtein-1 check so spelling mistakes in user queries
 * (e.g. "algorithim", "normaliztion", "clustring") still match exact document terms.
 */
function isEditDistanceAtMostOne(a: string, b: string): boolean {
  if (a === b) return true;
  const la = a.length;
  const lb = b.length;
  if (Math.abs(la - lb) > 1) return false;
  if (la < 5 || lb < 5) return false;

  let i = 0;
  let j = 0;
  let edits = 0;
  while (i < la && j < lb) {
    if (a[i] === b[j]) {
      i++;
      j++;
    } else {
      edits++;
      if (edits > 1) return false;
      if (la > lb) {
        i++;
      } else if (lb > la) {
        j++;
      } else {
        i++;
        j++;
      }
    }
  }
  return true;
}

function tokenOverlapJaccard(tokensA: Set<string>, tokensB: Set<string>): number {
  if (tokensA.size === 0 || tokensB.size === 0) return 0;
  let intersection = 0;
  for (const t of tokensA) {
    if (tokensB.has(t)) intersection++;
  }
  const union = tokensA.size + tokensB.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

/**
 * Word-boundary + typo-tolerant lexical scorer with bigram phrase boost & metadata signal.
 */
export function lexicalSimilarity(
  query: string,
  passage: string,
  topic = "",
  documentName = "",
  idfMap?: Map<string, number>
): number {
  const qTokens = Array.from(new Set(tokenizeText(query)));
  if (qTokens.length === 0) return 0;

  const bodyTokens = tokenizeText(passage);
  const bodySet = new Set(bodyTokens);
  const metaTokens = new Set(tokenizeText(`${topic} ${documentName.replace(/\.[^.]+$/, "")}`));

  let weightedHits = 0;
  let totalWeight = 0;

  for (const qt of qTokens) {
    const idf = idfMap?.get(qt) ?? 1;
    totalWeight += idf;

    if (bodySet.has(qt)) {
      weightedHits += 1 * idf;
    } else if (metaTokens.has(qt)) {
      weightedHits += 0.75 * idf;
    } else {
      // Prefix stem match (e.g. "normalize" <-> "normalization") or edit-distance-1 typo match
      let matched = false;
      for (const bt of bodySet) {
        if (
          (qt.length >= 5 && bt.length >= 5 && (bt.startsWith(qt.slice(0, 5)) || qt.startsWith(bt.slice(0, 5)))) ||
          isEditDistanceAtMostOne(qt, bt)
        ) {
          weightedHits += 0.8 * idf;
          matched = true;
          break;
        }
      }
      if (!matched && topic) {
        for (const mt of metaTokens) {
          if (isEditDistanceAtMostOne(qt, mt)) {
            weightedHits += 0.6 * idf;
            break;
          }
        }
      }
    }
  }

  // Bigram phrase bonus when consecutive query terms appear adjacent in passage
  let phraseBonus = 0;
  if (qTokens.length >= 2) {
    const lowerPassage = passage.toLowerCase();
    for (let i = 0; i < qTokens.length - 1; i++) {
      const bigram = `${qTokens[i]} ${qTokens[i + 1]}`;
      if (lowerPassage.includes(bigram)) {
        phraseBonus += 0.08;
      }
    }
    phraseBonus = Math.min(0.2, phraseBonus);
  }

  const baseScore = totalWeight > 0 ? weightedHits / totalWeight : 0;
  return Math.min(1, baseScore + phraseBonus);
}

export function rankChunksByVector(params: {
  query: string;
  queryEmbedding: number[];
  subQueryEmbeddings?: number[][];
  chunks: DocumentChunk[];
  topK: number;
  minScore: number;
  hybridSearch: boolean;
  reranking: boolean;
  knowledgeBaseId?: string;
  allowedDocumentIds?: string[];
  preferredDocumentIds?: string[];
  intent?: RagQuestionIntent;
}): RetrievalHit[] {
  let filtered = params.knowledgeBaseId
    ? params.chunks.filter((c) => c.knowledgeBaseId === params.knowledgeBaseId)
    : params.chunks;

  if (params.allowedDocumentIds !== undefined) {
    const allowed = new Set(params.allowedDocumentIds);
    filtered = filtered.filter((c) => allowed.has(c.documentId));
  }

  if (filtered.length === 0) return [];

  // Build corpus IDF map across filtered chunks for true BM25-like term weighting
  const docFreq = new Map<string, number>();
  const chunkTokenSets = new Map<string, Set<string>>();
  for (const c of filtered) {
    const tSet = new Set(tokenizeText(`${c.topic} ${c.text}`));
    chunkTokenSets.set(c.id, tSet);
    for (const t of tSet) {
      docFreq.set(t, (docFreq.get(t) ?? 0) + 1);
    }
  }
  const N = filtered.length;
  const idfMap = new Map<string, number>();
  for (const [term, df] of docFreq.entries()) {
    idfMap.set(term, Math.log(1 + (N - df + 0.5) / (df + 0.5)));
  }

  const preferredDocSet = new Set(params.preferredDocumentIds ?? []);
  const intent = params.intent ?? "factual";

  // Dynamic hybrid weight: prioritize semantic similarity while preserving strong lexical precision
  const hybridWeight = params.hybridSearch
    ? intent === "factual" || intent === "formula_numerical"
      ? 0.28
      : 0.22
    : 0;

  const allQueryEmbeddings: number[][] = [];
  if (Array.isArray(params.queryEmbedding) && params.queryEmbedding.length > 0) {
    allQueryEmbeddings.push(params.queryEmbedding);
  }
  if (Array.isArray(params.subQueryEmbeddings)) {
    for (const emb of params.subQueryEmbeddings) {
      if (Array.isArray(emb) && emb.length > 0) {
        allQueryEmbeddings.push(emb);
      }
    }
  }

  interface ScoredCandidate {
    chunk: DocumentChunk;
    semanticScore: number;
    subQueryScores: number[];
    lexicalScore: number;
    combinedScore: number;
    tokens: Set<string>;
  }

  const scored: ScoredCandidate[] = filtered
    .map((chunk) => {
      const hasChunkVec = Array.isArray(chunk.embedding) && chunk.embedding.length > 0;
      const lexicalScore = lexicalSimilarity(
        params.query,
        chunk.text,
        chunk.topic,
        chunk.documentName,
        idfMap
      );

      let semanticScore = 0;
      const subQueryScores: number[] = [];

      if (allQueryEmbeddings.length > 0 && hasChunkVec) {
        for (const qEmb of allQueryEmbeddings) {
          if (chunk.embedding.length === qEmb.length) {
            const sim = Math.max(0, cosineSimilarity(qEmb, chunk.embedding));
            subQueryScores.push(sim);
            if (sim > semanticScore) semanticScore = sim;
          }
        }
      }

      let combinedScore = 0;
      if (subQueryScores.length > 0) {
        combinedScore = (1 - hybridWeight) * semanticScore + hybridWeight * lexicalScore;
        if (params.reranking && lexicalScore > 0.45 && semanticScore > 0.35) {
          combinedScore = Math.min(1, combinedScore + 0.05);
        }
      } else {
        semanticScore = 0;
        combinedScore = params.hybridSearch ? lexicalScore : 0;
      }

      // Boost explicitly named documents (e.g. "Summarize DBMS-Normalization.pdf")
      if (preferredDocSet.size > 0 && preferredDocSet.has(chunk.documentId)) {
        combinedScore = Math.min(1, combinedScore + (intent === "summary" ? 0.18 : 0.1));
      }

      return {
        chunk,
        semanticScore,
        subQueryScores,
        lexicalScore,
        combinedScore,
        tokens: chunkTokenSets.get(chunk.id) ?? new Set<string>(),
      };
    })
    .filter((item) => item.combinedScore >= params.minScore)
    .sort((a, b) => b.combinedScore - a.combinedScore);

  if (scored.length === 0) return [];

  const targetK = Math.max(1, Math.min(20, params.topK));
  const bestScore = scored[0].combinedScore;

  // For focused factual/explanation queries, prune weak irrelevant tail passages far below peak
  const isBroadSynthesis =
    intent === "summary" ||
    intent === "comparison" ||
    intent === "multi_doc" ||
    intent === "detailed_explanation";

  const relevanceFloor = isBroadSynthesis
    ? params.minScore
    : Math.max(params.minScore, bestScore > 0.65 ? Math.min(0.42, bestScore * 0.55) : params.minScore);

  const viable = scored.filter((item) => item.combinedScore >= relevanceFloor);
  if (viable.length === 0) return [];

  // Step A: For multi-sub-query comparisons, guarantee top hits from EACH sub-query first
  const selected: ScoredCandidate[] = [];
  const selectedIds = new Set<string>();

  const isNearDuplicate = (cand: ScoredCandidate): boolean => {
    for (const prev of selected) {
      if (prev.chunk.id === cand.chunk.id) return true;
      const jaccard = tokenOverlapJaccard(prev.tokens, cand.tokens);
      if (jaccard > 0.78) return true;
    }
    return false;
  };

  if (allQueryEmbeddings.length > 1 && (intent === "comparison" || intent === "multi_doc" || intent === "detailed_explanation")) {
    for (let sqIdx = 1; sqIdx < allQueryEmbeddings.length; sqIdx++) {
      const subSorted = [...viable]
        .filter((c) => (c.subQueryScores[sqIdx] ?? 0) >= params.minScore)
        .sort((a, b) => (b.subQueryScores[sqIdx] ?? 0) - (a.subQueryScores[sqIdx] ?? 0));
      let addedForSub = 0;
      for (const cand of subSorted) {
        if (selected.length >= targetK || addedForSub >= 2) break;
        if (!isNearDuplicate(cand)) {
          selected.push(cand);
          selectedIds.add(cand.chunk.id);
          addedForSub++;
        }
      }
    }
  }

  // Step B: MMR / Diversity-aware selection + near-duplicate removal
  const remaining = viable.filter((c) => !selectedIds.has(c.chunk.id));
  const lambda = isBroadSynthesis ? 0.72 : 0.88; // More diversity for summaries/comparisons/multi-doc

  while (selected.length < targetK && remaining.length > 0) {
    let bestIdx = -1;
    let bestMmr = -Infinity;

    for (let i = 0; i < remaining.length; i++) {
      const cand = remaining[i];
      if (isNearDuplicate(cand)) continue;

      let maxRedundancy = 0;
      for (const prev of selected) {
        let overlap = tokenOverlapJaccard(prev.tokens, cand.tokens);
        // Light diversity bonus across different documents on multi-doc / comparison queries
        if ((intent === "multi_doc" || intent === "comparison") && prev.chunk.documentId === cand.chunk.documentId) {
          overlap = Math.min(1, overlap + 0.12);
        }
        if (overlap > maxRedundancy) maxRedundancy = overlap;
      }

      const mmrScore = lambda * cand.combinedScore - (1 - lambda) * maxRedundancy;
      if (mmrScore > bestMmr) {
        bestMmr = mmrScore;
        bestIdx = i;
      }
    }

    if (bestIdx === -1) break;
    const picked = remaining.splice(bestIdx, 1)[0];
    selected.push(picked);
    selectedIds.add(picked.chunk.id);
  }

  // Final presentation order: sort by combinedScore descending (keep logical reading order within same doc for summaries)
  if (intent === "summary") {
    selected.sort((a, b) => {
      if (a.chunk.documentId === b.chunk.documentId) {
        return a.chunk.chunkIndex - b.chunk.chunkIndex;
      }
      return b.combinedScore - a.combinedScore;
    });
  } else {
    selected.sort((a, b) => b.combinedScore - a.combinedScore);
  }

  return selected.map((item, idx) => ({
    citationNumber: idx + 1,
    chunkId: item.chunk.id,
    documentId: item.chunk.documentId,
    documentName: item.chunk.documentName,
    chunkIndex: item.chunk.chunkIndex,
    pageNumber: hasSourcePage(item.chunk.documentName, item.chunk.pageNumber)
      ? item.chunk.pageNumber
      : 0,
    topic: item.chunk.topic,
    text: item.chunk.text,
    semanticScore: Number(item.semanticScore.toFixed(4)),
    lexicalScore: Number(item.lexicalScore.toFixed(4)),
    combinedScore: Number(item.combinedScore.toFixed(4)),
  }));
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function fileTypeColor(fileType: string): string {
  if (fileType === "PDF") return "#ff5d73";
  if (fileType === "MD") return "#38e0ff";
  if (fileType === "TXT" || fileType === "CSV") return "#34d399";
  return "#ffb347";
}
