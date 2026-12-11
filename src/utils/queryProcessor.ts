import type { RagQuestionIntent } from "../types/nexus";

export interface ConversationTurn {
  role: "user" | "assistant";
  content: string;
}

export interface DocumentMetaRef {
  id: string;
  name: string;
}

export interface ProcessedQuery {
  originalQuery: string;
  processedQuery: string;
  subQueries: string[];
  intent: RagQuestionIntent;
  isFollowUp: boolean;
  isAmbiguous: boolean;
  mentionedDocumentIds: string[];
  recommendedTopK: number;
  relevantHistory: ConversationTurn[];
}

const FOLLOW_UP_PRONOUN_RE =
  /\b(it|its|they|them|their|that|this|these|those|both|former|latter|above|previous|same|one|ones)\b/i;

const FOLLOW_UP_CONTINUATION_RE =
  /^(?:what about|how about|and\b|also\b|more\b|elaborate|explain more|tell me more|give (?:me )?(?:an? )?example|why\??|how\??|advantages|disadvantages|pros|cons|benefits|limitations|compare both|in simpler|simplify|break (?:it|that|this) down|isko|iska|usko|isse|pehle|previous\s+answer|isko\s+|thoda\s+short|aur\s+easy|continue|same\s+pehle)/i;

const COMPARISON_RE =
  /\b(compare|comparison|versus|vs\.?|difference(?:s)? between|differ(?:s|ence)?|contrast|pros and cons|better than|distinguish between)\b/i;

const SUMMARY_RE =
  /\b(summarize|summary|summarise|overview|key points|main points|main ideas|tl;dr|tldr|brief|recap|outline|high[- ]level|what is (?:this|the) (?:doc|document|file|pdf|paper) about|all important points)\b/i;

const STEP_BY_STEP_RE =
  /\b(step[- ]by[- ]step|steps (?:to|of|in|for)|how (?:to|does .* work)|workflow|procedure|stages of|pipeline|walk ?through|sequence of)\b/i;

const FORMULA_NUMERICAL_RE =
  /\b(formula|equation|calculate|calculation|compute|numerical|math|derive|derivation|time complexity|space complexity|big[- ]?o|O\(|rate|ratio|percentage|metric|score|algorithm complexity)\b/i;

const DETAILED_RE =
  /\b(in detail|detailed|deep dive|thoroughly|comprehensive|elaborate|extensively|complete explanation|in depth)\b/i;

const EXPLANATION_RE =
  /\b(explain|why\b|how does|how do|describe|concept of|meaning of|what is meant|simple (?:terms|language|words)|advantages|disadvantages|benefits|limitations|example|examples|role of|purpose of)\b/i;

const MULTI_DOC_RE =
  /\b(both documents|all documents|across (?:all |my |the )?(?:documents|files|sources|notes)|multiple (?:documents|files|sources)|combine .* sources)\b/i;

const NOT_FOUND_MARKER = "couldn't find this information in your uploaded documents";

const GENERAL_CHAT_RE =
  /^(?:hi|hello|hey|hii|hiii|namaste|namaskar|good\s+(?:morning|afternoon|evening)|how\s+are\s+you|how\s+r\s+u|kya\s+haal\s+(?:hai|h)|aap\s+kaise\s+ho|howdy|thanks|thank\s+you|thnx|bye|goodbye|who\s+are\s+you|what\s+can\s+you\s+do)[\s?.!]*$/i;

const GREETING_FORMAT_REQUEST_RE =
  /^(?:hi|hello|hey|hii|hiii|namaste|namaskar)[\s,!.?]+(?:please\s+)?(?:reply|respond)\s+(?:with\s+)?(?:exactly|only)\b.+$/i;

const CODING_RE =
  /\b(write|create|build|make|generate|implement|fix|debug|refactor|optimize|add|convert)\b.*\b(code|react|javascript|typescript|python|java|c\+\+|sql|html|css|function|component|app|application|bug|error)\b/i;

const WRITING_RE =
  /\b(write|draft|compose|rewrite|rephrase|summarize|translate|email|essay|article|caption|content|copy|post)\b/i;

const DATA_RE =
  /\b(analyze|analyse|analyze\s+this|compare\s+these|csv|dataset|data|chart|graph|statistics|metrics|spreadsheet)\b/i;

const STUDY_RE =
  /\b(flashcards?|mcqs?|multiple[- ]choice|quiz|exam|study\s+(?:help|guide)|explain\s+like|beginner)\b/i;

const DOCUMENT_RE =
  /\b(uploaded|my\s+(?:pdf|document|file|files|doc|docs)|page\s+\d+|according\s+to\s+(?:the\s+)?(?:document|file|pdf|uploaded)|from\s+(?:the\s+)?(?:document|file|pdf)|summarize\s+(?:my|the)\s+(?:pdf|document|file)|answer\s+.*(?:document|file|pdf))\b/i;

function normalizeWhitespace(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

function cleanFileStem(name: string): string {
  return name
    .replace(/\.[^.]+$/, "")
    .replace(/[_-]+/g, " ")
    .toLowerCase()
    .trim();
}

/**
 * Detect whether the user explicitly referenced one or more uploaded documents by name.
 */
function detectMentionedDocuments(query: string, documents: DocumentMetaRef[]): string[] {
  if (!documents.length) return [];
  const lower = query.toLowerCase();
  const normalizedQuery = lower.replace(/[_-]+/g, " ");
  const matched: string[] = [];

  for (const doc of documents) {
    const fullLower = doc.name.toLowerCase();
    const stem = cleanFileStem(doc.name);
    if (lower.includes(fullLower)) {
      matched.push(doc.id);
      continue;
    }
    if (stem.length >= 4 && normalizedQuery.includes(stem)) {
      matched.push(doc.id);
      continue;
    }
    // Check distinctive multi-word stem tokens (length >= 4, excluding generic words)
    const stemWords = stem
      .split(/\s+/)
      .filter((w) => w.length >= 4 && !/^(notes|guide|document|file|report|test|final|paper|doc|pdf)$/.test(w));
    if (stemWords.length >= 2 && stemWords.every((w) => normalizedQuery.includes(w))) {
      matched.push(doc.id);
    }
  }
  return matched;
}

/**
 * Extract sub-queries for comparison ("Compare A vs B") or long multi-requirement questions
 * so semantic retrieval pulls balanced evidence for EVERY requested entity/requirement.
 */
function buildSubQueries(processedQuery: string, intent: RagQuestionIntent): string[] {
  const subs: string[] = [processedQuery];

  if (intent === "comparison") {
    // Pattern 1: "compare A and/vs/with/versus B"
    const m1 = processedQuery.match(
      /(?:compare|contrast|difference(?:s)? between|distinguish between)\s+(.+?)\s+(?:vs\.?|versus|and|with|against)\s+([^?.!]+)/i
    );
    // Pattern 2: "A vs/versus B"
    const m2 =
      !m1 &&
      processedQuery.match(/^(.{3,90}?)\s+(?:vs\.?|versus)\s+(.{3,90}?)(?:[?.!]|$)/i);

    const match = m1 || m2;
    if (match) {
      const left = normalizeWhitespace(match[1].replace(/^(?:the|how|what is)\s+/i, ""));
      const right = normalizeWhitespace(
        match[2].replace(/\s+(?:in|from|according to|based on)\s+.*$/i, "")
      );
      if (left.length >= 2) subs.push(left);
      if (right.length >= 2) subs.push(right);
    }
  }

  // Long multi-requirement prompts: split into up to 2 focused sub-clauses
  if (processedQuery.length > 160 && subs.length === 1) {
    const parts = processedQuery
      .split(/(?:\?\s+|;\s+|\n+|\b(?:also|additionally|secondly|finally|and also)\b)/i)
      .map((p) => normalizeWhitespace(p))
      .filter((p) => p.length >= 22);
    if (parts.length >= 2) {
      for (const p of parts.slice(0, 2)) {
        if (!subs.includes(p)) subs.push(p);
      }
    }
  }

  return subs.slice(0, 3);
}

/**
 * Select only genuinely relevant recent turns from the current conversation so old turns
 * do NOT pollute unrelated new questions.
 */
function selectRelevantHistory(
  query: string,
  history: ConversationTurn[],
  isFollowUp: boolean
): ConversationTurn[] {
  const cleanHistory = (history || []).filter(
    (m) => m.content && !m.content.toLowerCase().includes(NOT_FOUND_MARKER)
  );
  if (cleanHistory.length === 0) return [];
  if (isFollowUp) {
    return cleanHistory.slice(-4);
  }
  // For non-follow-up questions, only keep the last 2 turns if they share meaningful keywords
  const lastPair = cleanHistory.slice(-2);
  const qWords = new Set(
    query
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .split(/\s+/)
      .filter((w) => w.length >= 4)
  );
  if (qWords.size === 0) return [];
  const histText = lastPair.map((m) => m.content.toLowerCase()).join(" ");
  let overlap = 0;
  for (const w of qWords) {
    if (histText.includes(w)) overlap += 1;
  }
  return overlap >= 2 ? lastPair : [];
}

/**
 * Main Query Processor: understands intent, resolves follow-up references safely,
 * identifies mentioned documents, decomposes comparisons/multi-part questions,
 * and computes optimal retrieval parameters.
 */
export function processUserQuery(params: {
  question: string;
  history?: ConversationTurn[];
  documents?: DocumentMetaRef[];
  baseTopK?: number;
}): ProcessedQuery {
  const originalQuery = normalizeWhitespace(params.question);
  const history = params.history ?? [];
  const documents = params.documents ?? [];
  const baseTopK = Math.max(3, Math.min(12, params.baseTopK ?? 5));

  const words = originalQuery.split(/\s+/).filter(Boolean);
  const usableHistory = history.filter(
    (m) => m.content && !m.content.toLowerCase().includes(NOT_FOUND_MARKER)
  );
  const lastUserTurn = [...usableHistory].reverse().find((m) => m.role === "user");
  const lastAssistantTurn = [...usableHistory].reverse().find((m) => m.role === "assistant");

  const hasReferenceCue =
    FOLLOW_UP_CONTINUATION_RE.test(originalQuery) ||
    (words.length <= 16 && FOLLOW_UP_PRONOUN_RE.test(originalQuery));

  const isFollowUp = Boolean(lastUserTurn && hasReferenceCue);

  // Detect genuinely ambiguous queries (unresolved pronouns with NO prior context, or ultra-vague 1-3 word prompts)
  const genericOnly =
    /^(?:explain|describe|tell me|help|info|details|more|this|that|it|both|compare|compare both|summarize|summary|what|why|how|notes|docs|document|anything)[\s?.!]*$/i.test(
      originalQuery
    );
  const unresolvedPronounWithoutHistory =
    !lastUserTurn &&
    words.length <= 7 &&
    (FOLLOW_UP_CONTINUATION_RE.test(originalQuery) || /\b(this|that|it|its|they|them|both)\b/i.test(originalQuery)) &&
    !SUMMARY_RE.test(originalQuery);

  const isAmbiguous =
    (!isFollowUp && genericOnly && !SUMMARY_RE.test(originalQuery)) ||
    unresolvedPronounWithoutHistory;

  // Build resolved standalone retrieval query for follow-ups without letting history hijack new questions
  let processedQuery = originalQuery;
  if (isFollowUp && lastUserTurn) {
    const prevUserTopic = normalizeWhitespace(lastUserTurn.content).slice(0, 180);
    // Extract concise subject context from last assistant answer (first sentence, stripped of citations)
    const prevAssistantLead = lastAssistantTurn
      ? normalizeWhitespace(
          lastAssistantTurn.content
            .replace(/\[\d+\]/g, "")
            .replace(/[#*`|]/g, " ")
            .split(/(?<=[.!?])\s+/)[0] || ""
        ).slice(0, 140)
      : "";
    processedQuery = prevAssistantLead
      ? `${originalQuery} (Context from previous turn: ${prevUserTopic} — ${prevAssistantLead})`
      : `${originalQuery} (Context from previous turn: ${prevUserTopic})`;
  }

  const mentionedDocumentIds = detectMentionedDocuments(processedQuery, documents);

  // Classify intent in priority order
  let intent: RagQuestionIntent = "factual";
  const isNonDocumentGreetingRequest =
    GREETING_FORMAT_REQUEST_RE.test(originalQuery) &&
    !DOCUMENT_RE.test(originalQuery) &&
    !/\b(?:pdf|document|file|page|source)\b/i.test(originalQuery) &&
    mentionedDocumentIds.length === 0;
  if (GENERAL_CHAT_RE.test(originalQuery) || isNonDocumentGreetingRequest) {
    intent = "general_chat";
  } else if (CODING_RE.test(originalQuery)) {
    intent = "coding";
  } else if (SUMMARY_RE.test(originalQuery)) {
    intent = "summary";
  } else if (/\bmcqs?\b|multiple[- ]choice|flashcard|quiz/i.test(originalQuery)) {
    intent = "mcq";
  } else if (WRITING_RE.test(originalQuery) && !DOCUMENT_RE.test(originalQuery)) {
    intent = "writing";
  } else if (DATA_RE.test(originalQuery) && !DOCUMENT_RE.test(originalQuery)) {
    intent = "data_analysis";
  } else if (STUDY_RE.test(originalQuery) && !DOCUMENT_RE.test(originalQuery)) {
    intent = "study";
  } else if (COMPARISON_RE.test(originalQuery)) {
    intent = "comparison";
  } else if (FORMULA_NUMERICAL_RE.test(originalQuery)) {
    intent = "formula_numerical";
  } else if (STEP_BY_STEP_RE.test(originalQuery)) {
    intent = "step_by_step";
  } else if (MULTI_DOC_RE.test(originalQuery) || mentionedDocumentIds.length >= 2) {
    intent = "multi_doc";
  } else if (isAmbiguous) {
    intent = "ambiguous";
  } else if (DETAILED_RE.test(originalQuery) || originalQuery.length > 220) {
    intent = "detailed_explanation";
  } else if (EXPLANATION_RE.test(originalQuery)) {
    intent = "explanation";
  } else {
    intent = "factual";
  }

  const subQueries = buildSubQueries(processedQuery, intent);
  const relevantHistory = selectRelevantHistory(originalQuery, history, isFollowUp);

  // Widen candidate window for synthesis / summary / comparison / detailed questions
  const recommendedTopK =
    intent === "summary" ||
    intent === "comparison" ||
    intent === "multi_doc" ||
    intent === "detailed_explanation"
      ? Math.min(12, Math.max(baseTopK + 3, 8))
      : Math.min(10, Math.max(baseTopK, 6));

  return {
    originalQuery,
    processedQuery,
    subQueries,
    intent,
    isFollowUp,
    isAmbiguous,
    mentionedDocumentIds,
    recommendedTopK,
    relevantHistory,
  };
}
