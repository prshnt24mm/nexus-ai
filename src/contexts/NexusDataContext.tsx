import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { useAuth } from "./AuthContext";
import {
  DEFAULT_RAG_SETTINGS,
  DEFAULT_AUTOMATIONS,
  DEFAULT_INTEGRATIONS,
  type AutomationRules,
  type ChatMessage,
  type CitationRecord,
  type Conversation,
  type DocumentChunk,
  type DocumentCollection,
  type EngineHealthState,
  type IntegrationConfig,
  type KnowledgeBase,
  type NexusDocument,
  type PipelineLogEntry,
  type QueryLog,
  type RagDebugTrace,
  type RagSettings,
  type RetrievalHit,
  type StudyDeck,
  type TeamMember,
  type UploadTask,
  type UserProfile,
} from "../types/nexus";
import {
  addTeamMemberDoc,
  appendChatMessage,
  createCollectionDoc,
  createConversation,
  createKnowledgeBaseDoc,
  deleteCollectionDoc,
  deleteConversationAndMessages,
  deleteDocumentAndChunks,
  deleteKnowledgeBaseDoc,
  ensureUserProfile,
  listCitations,
  listCollections,
  listConversationMessages,
  listConversations,
  listKnowledgeBases,
  listQueryLogs,
  listStudyDecks,
  listTeamMembers,
  listUserChunks,
  listUserDocuments,
  reindexDocumentChunks,
  removeTeamMemberDoc,
  renameDocumentAndChunks,
  saveCitationDoc,
  saveDocumentAndChunks,
  saveQueryLogDoc,
  saveStudyDeckDoc,
  updateCollectionDoc,
  updateTeamMemberRoleDoc,
  updateUserProfilePatch,
} from "../services/firestoreService";
import {
  checkApiHealth,
  embedTextsApi,
  extractDocumentTextApi,
  generateRagAnswerApi,
  generateStudyCardsApi,
  streamRagAnswerApi,
} from "../services/apiClient";
import {
  getBundledDocumentCorpus,
  hasRelevantBundledPassage,
  type BundledDocumentCorpus,
} from "../services/bundledDocuments";
import { selectStudyPassages } from "../utils/studyAssistant";
import {
  MAX_FILE_SIZE_BYTES,
  rankChunksByVector,
  resolveDuplicateFileName,
  splitTextIntoChunks,
  hasSourcePage,
  validateUploadFile,
} from "../utils/ragMath";
import { processUserQuery } from "../utils/queryProcessor";
import {
  getOrCreateGuestId,
  loadGuestWorkspace,
  saveGuestWorkspace,
} from "../utils/guestStore";

interface NexusDataContextValue {
  loading: boolean;
  isGuestMode: boolean;
  guestId: string;
  engineHealth: EngineHealthState;
  profile: UserProfile | null;
  documents: NexusDocument[];
  chunks: DocumentChunk[];
  conversations: Conversation[];
  activeConversationId: string | null;
  messages: ChatMessage[];
  knowledgeBases: KnowledgeBase[];
  collections: DocumentCollection[];
  citations: CitationRecord[];
  queryLogs: QueryLog[];
  teamMembers: TeamMember[];
  studyDecks: StudyDeck[];
  pipelineLogs: PipelineLogEntry[];
  uploadTasks: UploadTask[];
  isStreaming: boolean;
  streamingText: string;
  streamingQuestion: string | null;
  isDeveloperDebugAvailable: boolean;
  lastDebugTrace: RagDebugTrace | null;
  toastMessage: string | null;
  showToast: (msg: string) => void;
  refreshAll: () => Promise<void>;
  checkEngineHealth: () => Promise<EngineHealthState>;
  cancelActiveQuery: () => void;
  selectConversation: (convId: string) => Promise<void>;
  startNewConversation: () => Promise<void>;
  deleteConversation: (convId: string) => Promise<void>;
  uploadDocuments: (
    files: FileList | File[],
    knowledgeBaseId?: string
  ) => Promise<{ succeeded: number; failed: number; errors: string[] }>;
  retryUploadTask: (taskId: string) => Promise<void>;
  clearUploadTasks: () => void;
  renameDocument: (doc: NexusDocument, newName: string) => Promise<void>;
  getDocumentFullText: (docId: string) => string;
  reindexDocument: (doc: NexusDocument) => Promise<void>;
  removeDocument: (doc: NexusDocument) => Promise<void>;
  updateProfileDisplayName: (displayName: string) => Promise<void>;
  askRag: (
    question: string,
    options?: { saveToConversation?: boolean; knowledgeBaseId?: string; collectionId?: string }
  ) => Promise<{
    answer: string;
    hits: RetrievalHit[];
    groundedScore: number;
    latencyMs: number;
    ttftMs?: number;
    notFound: boolean;
    cancelled?: boolean;
  }>;
  searchResearchLab: (
    queryText: string,
    knowledgeBaseId?: string
  ) => Promise<RetrievalHit[]>;
  createKnowledgeBase: (name: string, description: string) => Promise<void>;
  deleteKnowledgeBase: (kbId: string) => Promise<void>;
  createCollection: (name: string) => Promise<void>;
  updateCollectionDocuments: (colId: string, docIds: string[]) => Promise<void>;
  deleteCollection: (colId: string) => Promise<void>;
  generateStudyDeck: (title?: string) => Promise<StudyDeck>;
  inviteTeamMember: (name: string, email: string, role?: TeamMember["role"]) => Promise<void>;
  updateMemberRole: (memberId: string, role: TeamMember["role"]) => Promise<void>;
  removeMember: (memberId: string) => Promise<void>;
  updateSettings: (next: RagSettings) => Promise<void>;
  updateIntegration: (name: string, cfg: IntegrationConfig) => Promise<void>;
  updateAutomations: (next: AutomationRules) => Promise<void>;
  runAutomationNow: () => Promise<string[]>;
}

const NexusDataContext = createContext<NexusDataContextValue | null>(null);

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const str = String(reader.result ?? "");
      resolve(str.includes(",") ? str.split(",")[1] : str);
    };
    reader.onerror = () => reject(new Error(`Failed to read "${file.name}".`));
    reader.readAsDataURL(file);
  });
}

function makeLocalId(prefix: string): string {
  const rand =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID().replace(/-/g, "").slice(0, 12)
      : Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

function isAbortErr(err: unknown): boolean {
  return (
    (err instanceof DOMException && err.name === "AbortError") ||
    (err instanceof Error && err.name === "AbortError")
  );
}

async function computeFileFingerprint(file: File): Promise<string> {
  try {
    if (typeof crypto !== "undefined" && crypto.subtle && typeof file.arrayBuffer === "function") {
      const buf = await file.arrayBuffer();
      const digest = await crypto.subtle.digest("SHA-256", buf);
      const bytes = Array.from(new Uint8Array(digest));
      return bytes.map((b) => b.toString(16).padStart(2, "0")).join("");
    }
  } catch {
    // Fallback to deterministic metadata + text slice hash
  }
  const head = await file.slice(0, 4096).text().catch(() => "");
  let hash = 2166136261;
  const input = `${file.size}:${file.type}:${head}`;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `fnv_${file.size}_${(hash >>> 0).toString(16)}`;
}

const CLIENT_EMBED_CACHE_MAX = 100;

export const NexusDataProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, authReady, updateDisplayName } = useAuth();
  const isCloudSignedIn = Boolean(user && user.emailVerified);
  const isGuestMode = !isCloudSignedIn;
  const [guestId] = useState<string>(() => getOrCreateGuestId());

  const [engineHealth, setEngineHealth] = useState<EngineHealthState>({
    status: "checking",
    runtime: "local-dev-server",
    vectorStore: "firestore-and-local-cosine",
    qdrantConfigured: false,
    generationModel: DEFAULT_RAG_SETTINGS.llmModel,
    embeddingModel: DEFAULT_RAG_SETTINGS.embeddingModel,
    lastChecked: null,
  });

  const [loading, setLoading] = useState(false);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [documents, setDocuments] = useState<NexusDocument[]>([]);
  const [chunks, setChunks] = useState<DocumentChunk[]>([]);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [guestMessagesByConv, setGuestMessagesByConv] = useState<Record<string, ChatMessage[]>>({});
  const [knowledgeBases, setKnowledgeBases] = useState<KnowledgeBase[]>([]);
  const [collections, setCollections] = useState<DocumentCollection[]>([]);
  const [citations, setCitations] = useState<CitationRecord[]>([]);
  const [queryLogs, setQueryLogs] = useState<QueryLog[]>([]);
  const [teamMembers, setTeamMembers] = useState<TeamMember[]>([]);
  const [studyDecks, setStudyDecks] = useState<StudyDeck[]>([]);
  const [pipelineLogs, setPipelineLogs] = useState<PipelineLogEntry[]>([]);
  const [uploadTasks, setUploadTasks] = useState<UploadTask[]>([]);
  const [isStreaming, setIsStreaming] = useState(false);
  const [streamingText, setStreamingText] = useState("");
  const [streamingQuestion, setStreamingQuestion] = useState<string | null>(null);
  const [lastDebugTrace, setLastDebugTrace] = useState<RagDebugTrace | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const guestHydratedRef = useRef(false);
  const queryEmbedCacheRef = useRef<Map<string, number[]>>(new Map());
  const docFingerprintMapRef = useRef<Map<string, { docId: string; docName: string }>>(new Map());
  const activeAbortRef = useRef<AbortController | null>(null);
  const inFlightAskRef = useRef(false);
  const storageWarnedRef = useRef(false);

  // Strictly developer-only debug access: NEVER exposed to ordinary guest users.
  const isDeveloperDebugAvailable = (() => {
    if (typeof window === "undefined") return false;
    const params = new URLSearchParams(window.location.search);
    const devEmails = String(import.meta.env.VITE_DEVELOPER_EMAILS || "")
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    if (
      isCloudSignedIn &&
      user?.email &&
      devEmails.length > 0 &&
      devEmails.includes(user.email.toLowerCase())
    ) {
      return true;
    }
    if (import.meta.env.DEV) {
      try {
        if (params.get("devDebug") === "1") {
          window.localStorage.setItem("nexus_dev_debug", "1");
          return true;
        }
        if (params.get("devDebug") === "0") {
          window.localStorage.removeItem("nexus_dev_debug");
          return false;
        }
        return window.localStorage.getItem("nexus_dev_debug") === "1";
      } catch {
        return params.get("devDebug") === "1";
      }
    }
    return false;
  })();

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
  }, []);

  useEffect(() => {
    if (!toastMessage) return;
    const t = window.setTimeout(() => setToastMessage(null), 3500);
    return () => window.clearTimeout(t);
  }, [toastMessage]);

  const appendLog = useCallback((message: string) => {
    const entry: PipelineLogEntry = {
      id: makeLocalId("log"),
      timestamp: new Date().toLocaleTimeString(),
      message,
    };
    setPipelineLogs((prev) => [entry, ...prev].slice(0, 40));
  }, []);

  const functionsBaseUrl = profile?.settings.functionsBaseUrl || "";

  const checkEngineHealth = useCallback(async (): Promise<EngineHealthState> => {
    try {
      const h = await checkApiHealth(functionsBaseUrl);
      const next: EngineHealthState = {
        status: h.geminiConfigured ? "online" : "missing_key",
        runtime: h.runtime || "vercel-serverless",
        vectorStore: h.vectorStore || "firestore-and-local-cosine",
        qdrantConfigured: Boolean(h.qdrantConfigured),
        generationModel: h.generationModel || DEFAULT_RAG_SETTINGS.llmModel,
        embeddingModel: h.embeddingModel || DEFAULT_RAG_SETTINGS.embeddingModel,
        lastChecked: h.timestamp || new Date().toISOString(),
      };
      setEngineHealth(next);
      return next;
    } catch {
      const next: EngineHealthState = {
        status: "offline",
        runtime: "unreachable",
        vectorStore: "local-only",
        qdrantConfigured: false,
        generationModel: DEFAULT_RAG_SETTINGS.llmModel,
        embeddingModel: DEFAULT_RAG_SETTINGS.embeddingModel,
        lastChecked: new Date().toISOString(),
      };
      setEngineHealth(next);
      return next;
    }
  }, [functionsBaseUrl]);

  useEffect(() => {
    void checkEngineHealth();
  }, [checkEngineHealth]);

  const cancelActiveQuery = useCallback(() => {
    if (activeAbortRef.current) {
      activeAbortRef.current.abort();
      activeAbortRef.current = null;
      setIsStreaming(false);
      setStreamingText("");
      setStreamingQuestion(null);
      inFlightAskRef.current = false;
      appendLog("Cancelled active AI generation");
    }
  }, [appendLog]);

  const embedQueriesWithCache = useCallback(
    async (
      queries: string[],
      signal?: AbortSignal
    ): Promise<{ embeddings: number[][]; clientCacheHits: number }> => {
      const cache = queryEmbedCacheRef.current;
      const results: Array<number[] | null> = new Array(queries.length).fill(null);
      const missingTexts: string[] = [];
      const missingIndices: number[] = [];
      let clientCacheHits = 0;

      for (let i = 0; i < queries.length; i++) {
        const key = queries[i].trim().toLowerCase();
        const hit = cache.get(key);
        if (hit && hit.length > 0) {
          // Refresh LRU recency
          cache.delete(key);
          cache.set(key, hit);
          results[i] = hit;
          clientCacheHits += 1;
        } else {
          missingTexts.push(queries[i]);
          missingIndices.push(i);
        }
      }

      if (missingTexts.length > 0) {
        const res = await embedTextsApi(missingTexts, functionsBaseUrl, signal);
        missingIndices.forEach((origIdx, j) => {
          const vec = res.embeddings[j] ?? [];
          results[origIdx] = vec;
          if (vec.length > 0) {
            const key = queries[origIdx].trim().toLowerCase();
            cache.set(key, vec);
            if (cache.size > CLIENT_EMBED_CACHE_MAX) {
              const oldest = cache.keys().next().value;
              if (oldest) cache.delete(oldest);
            }
          }
        });
      }

      return {
        embeddings: results.map((r) => r ?? []),
        clientCacheHits,
      };
    },
    [functionsBaseUrl]
  );

  // Sync in-memory fingerprint map whenever documents list updates
  useEffect(() => {
    const validIds = new Set(documents.map((d) => d.id));
    for (const [k, v] of docFingerprintMapRef.current.entries()) {
      if (!validIds.has(v.docId)) {
        docFingerprintMapRef.current.delete(k);
      }
    }
    for (const d of documents) {
      if (d.contentHash) {
        docFingerprintMapRef.current.set(`${d.knowledgeBaseId || ""}:${d.contentHash}`, {
          docId: d.id,
          docName: d.name,
        });
      }
    }
  }, [documents]);

  // Persist Guest Workspace cleanly whenever state updates in guest mode
  useEffect(() => {
    if (!isGuestMode || !guestHydratedRef.current || !profile) return;
    const saveRes = saveGuestWorkspace({
      guestId,
      profile,
      documents,
      chunks,
      conversations,
      messagesByConv: guestMessagesByConv,
      knowledgeBases,
      collections,
      citations,
      queryLogs,
      teamMembers,
      studyDecks,
    });
    if (saveRes.quotaExceeded && !storageWarnedRef.current) {
      storageWarnedRef.current = true;
      showToast(
        "Browser storage limit reached. Remove unused files or chat data to free local storage."
      );
    }
  }, [
    isGuestMode,
    guestId,
    profile,
    documents,
    chunks,
    conversations,
    guestMessagesByConv,
    knowledgeBases,
    collections,
    citations,
    queryLogs,
    teamMembers,
    studyDecks,
  ]);

  const refreshAll = useCallback(async () => {
    if (!authReady) return;

    if (!user || !user.emailVerified) {
      const snap = loadGuestWorkspace(guestId);
      guestHydratedRef.current = true;
      setProfile(snap.profile);
      setDocuments(snap.documents);
      setChunks(snap.chunks);
      setConversations(snap.conversations);
      setGuestMessagesByConv(snap.messagesByConv);
      setKnowledgeBases(snap.knowledgeBases);
      setCollections(snap.collections);
      setCitations(snap.citations);
      setQueryLogs(snap.queryLogs);
      setTeamMembers(snap.teamMembers);
      setStudyDecks(snap.studyDecks);

      if (snap.conversations.length > 0) {
        const firstId = snap.conversations[0].id;
        setActiveConversationId(firstId);
        setMessages(snap.messagesByConv[firstId] ?? []);
      } else {
        setActiveConversationId(null);
        setMessages([]);
      }
      appendLog(
        `Guest workspace ready (${snap.documents.length} docs · ${snap.chunks.length} embedded chunks)`
      );
      return;
    }

    guestHydratedRef.current = false;
    setLoading(true);
    try {
      const [
        prof,
        docs,
        chks,
        convs,
        kbs,
        cols,
        cits,
        logs,
        members,
        decks,
      ] = await Promise.all([
        ensureUserProfile({
          uid: user.uid,
          email: user.email,
          displayName: user.displayName,
          emailVerified: user.emailVerified,
        }),
        listUserDocuments(user.uid),
        listUserChunks(user.uid),
        listConversations(user.uid),
        listKnowledgeBases(user.uid),
        listCollections(user.uid),
        listCitations(user.uid),
        listQueryLogs(user.uid),
        listTeamMembers(user.uid),
        listStudyDecks(user.uid),
      ]);

      setProfile(prof);
      setDocuments(docs);
      setChunks(chks);
      setConversations(convs);
      setKnowledgeBases(kbs);
      setCollections(cols);
      setCitations(cits);
      setQueryLogs(logs);
      setTeamMembers(members);
      setStudyDecks(decks);

      if (convs.length > 0) {
        const firstId = convs[0].id;
        setActiveConversationId(firstId);
        const msgs = await listConversationMessages(user.uid, firstId);
        setMessages(msgs);
      } else {
        setActiveConversationId(null);
        setMessages([]);
      }

      appendLog(
        `Synced Firestore workspace (${docs.length} docs · ${chks.length} embedded chunks)`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to load workspace data.";
      showToast(msg);
      appendLog(`Sync error: ${msg}`);
    } finally {
      setLoading(false);
    }
  }, [authReady, user, guestId, appendLog, showToast]);

  useEffect(() => {
    void refreshAll();
  }, [refreshAll]);

  const selectConversation = async (convId: string) => {
    setActiveConversationId(convId);
    if (isCloudSignedIn && user) {
      const msgs = await listConversationMessages(user.uid, convId);
      setMessages(msgs);
    } else {
      setMessages(guestMessagesByConv[convId] ?? []);
    }
  };

  const startNewConversation = async () => {
    const title = `Session ${new Date().toLocaleTimeString()}`;
    if (isCloudSignedIn && user) {
      const conv = await createConversation(user.uid, title);
      setConversations((prev) => [conv, ...prev]);
      setActiveConversationId(conv.id);
      setMessages([]);
      appendLog("Started new Firestore conversation thread");
    } else {
      const now = new Date().toISOString();
      const conv: Conversation = {
        id: makeLocalId("conv"),
        ownerId: guestId,
        title,
        messageCount: 0,
        createdAt: now,
        updatedAt: now,
      };
      setConversations((prev) => [conv, ...prev]);
      setGuestMessagesByConv((prev) => ({ ...prev, [conv.id]: [] }));
      setActiveConversationId(conv.id);
      setMessages([]);
      appendLog("Started new conversation thread");
    }
  };

  const deleteConversation = async (convId: string) => {
    if (isCloudSignedIn && user) {
      await deleteConversationAndMessages(user.uid, convId);
    }
    const remaining = conversations.filter((c) => c.id !== convId);
    setConversations(remaining);
    setGuestMessagesByConv((prev) => {
      const copy = { ...prev };
      delete copy[convId];
      return copy;
    });
    if (activeConversationId === convId) {
      if (remaining.length > 0) {
        await selectConversation(remaining[0].id);
      } else {
        setActiveConversationId(null);
        setMessages([]);
      }
    }
    showToast("Conversation deleted");
  };

  const updateTask = (taskId: string, patch: Partial<UploadTask>) => {
    setUploadTasks((prev) =>
      prev.map((t) => (t.id === taskId ? { ...t, ...patch } : t))
    );
  };

  const processSingleFile = async (
    taskId: string,
    file: File,
    knowledgeBaseId: string,
    existingNames: string[]
  ): Promise<string> => {
    const settings = profile?.settings ?? DEFAULT_RAG_SETTINGS;
    updateTask(taskId, {
      stage: "validating",
      progress: 12,
      message: "Validating file type and size...",
      error: undefined,
    });

    const check = validateUploadFile(file);
    if (!check.valid || !check.fileType) {
      const errMsg = check.error || `Unsupported file: ${file.name}`;
      updateTask(taskId, {
        stage: "error",
        progress: 0,
        message: "Validation failed",
        error: errMsg,
      });
      throw new Error(errMsg);
    }

    // Content fingerprint check: skip redundant extraction & embedding for unchanged identical file in same KB
    const contentHash = await computeFileFingerprint(file);
    const fpKey = `${knowledgeBaseId || ""}:${contentHash}`;
    const existingSameContent = docFingerprintMapRef.current.get(fpKey);
    if (
      existingSameContent &&
      documents.some((d) => d.id === existingSameContent.docId && d.status === "indexed")
    ) {
      updateTask(taskId, {
        fileName: existingSameContent.docName,
        fileType: check.fileType,
        stage: "done",
        progress: 100,
        message: `Already indexed as "${existingSameContent.docName}" — skipped redundant embedding`,
        file: undefined,
      });
      appendLog(
        `Skipped duplicate unchanged file "${file.name}" (matches "${existingSameContent.docName}")`
      );
      return existingSameContent.docName;
    }

    const { resolvedName, wasDuplicate } = resolveDuplicateFileName(existingNames, file.name);
    if (wasDuplicate) {
      appendLog(`Duplicate filename "${file.name}" saved as "${resolvedName}"`);
    }

    updateTask(taskId, {
      fileName: resolvedName,
      fileType: check.fileType,
      stage: "extracting",
      progress: 30,
      message: `Extracting text from ${check.fileType}...`,
    });
    appendLog(`Extracting text from ${resolvedName} (${check.fileType})...`);

    let extractedText = "";
    try {
      if (check.fileType === "PDF") {
        const { extractPdfTextInBrowser } = await import("../services/pdfTextExtractor");
        const browserExtracted = await extractPdfTextInBrowser(file);
        if (browserExtracted) {
          extractedText = browserExtracted.text;
        } else if (file.size > MAX_FILE_SIZE_BYTES) {
          throw new Error(
            `"${resolvedName}" appears to be scanned or image-only. Searchable PDFs can be up to 25 MiB; scanned PDFs currently require OCR and must be 3 MiB or smaller. This does not mean the PDF is corrupt.`
          );
        } else {
          const base64Data = await fileToBase64(file);
          const res = await extractDocumentTextApi(
            { fileName: resolvedName, fileType: check.fileType, base64Data },
            functionsBaseUrl
          );
          extractedText = res.text;
        }
      } else if (check.fileType === "DOCX") {
        const base64Data = await fileToBase64(file);
        const res = await extractDocumentTextApi(
          { fileName: resolvedName, fileType: check.fileType, base64Data },
          functionsBaseUrl
        );
        extractedText = res.text;
      } else {
        const rawText = await file.text();
        const res = await extractDocumentTextApi(
          { fileName: resolvedName, fileType: check.fileType, rawText },
          functionsBaseUrl
        );
        extractedText = res.text;
      }
    } catch (err) {
      const errMsg =
        err instanceof Error ? err.message : `Failed to extract text from "${resolvedName}".`;
      updateTask(taskId, {
        stage: "error",
        progress: 30,
        message: "Extraction failed",
        error: errMsg,
      });
      appendLog(`Extraction failed for ${resolvedName}: ${errMsg}`);
      throw new Error(errMsg);
    }

    updateTask(taskId, {
      stage: "chunking",
      progress: 52,
      message: `Splitting text (${settings.chunkSize} chars, overlap ${settings.chunkOverlap})...`,
    });

    const drafts = splitTextIntoChunks(
      extractedText,
      settings.chunkSize || 800,
      settings.chunkOverlap ?? 120
    );
    if (drafts.length === 0) {
      const errMsg = `No readable text could be extracted from "${resolvedName}".`;
      updateTask(taskId, {
        stage: "error",
        progress: 52,
        message: "Chunking failed",
        error: errMsg,
      });
      throw new Error(errMsg);
    }

    updateTask(taskId, {
      stage: "embedding",
      progress: 74,
      message: `Generating ${drafts.length} Gemini vector embeddings...`,
    });
    appendLog(`Embedding ${drafts.length} chunks via ${settings.embeddingModel}...`);

    let embeddings: number[][];
    let dimensions = 0;
    try {
      const embedRes = await embedTextsApi(
        drafts.map((d) => d.text),
        functionsBaseUrl
      );
      embeddings = embedRes.embeddings;
      dimensions = embedRes.dimensions;
      if (!embeddings || embeddings.length !== drafts.length || dimensions === 0) {
        throw new Error("Embedding vector count or dimensions were invalid.");
      }
    } catch (embedErr) {
      const errMsg =
        embedErr instanceof Error
          ? embedErr.message
          : "Embedding API failed — document was not indexed.";
      updateTask(taskId, {
        stage: "error",
        progress: 74,
        message: "Embedding failed",
        error: errMsg,
      });
      appendLog(`Embedding error for ${resolvedName}: ${errMsg}`);
      throw new Error(errMsg);
    }

    const enrichedChunks = drafts.map((d, idx) => ({
      ...d,
      embedding: embeddings[idx],
    }));

    updateTask(taskId, {
      stage: "indexing",
      progress: 90,
      message: `Storing ${enrichedChunks.length} vectors (${dimensions}-d)...`,
    });

    if (isCloudSignedIn && user) {
      appendLog(`Writing ${resolvedName} + ${enrichedChunks.length} vectors to Firestore...`);
      const saved = await saveDocumentAndChunks({
        uid: user.uid,
        file,
        resolvedFileName: resolvedName,
        fileType: check.fileType,
        knowledgeBaseId,
        preview: extractedText.replace(/\s+/g, " ").slice(0, 360),
        chunks: enrichedChunks,
      });
      setDocuments((prev) => [saved.document, ...prev]);
      setChunks((prev) => [...saved.chunks, ...prev]);
      docFingerprintMapRef.current.set(fpKey, {
        docId: saved.document.id,
        docName: saved.document.name,
      });
      updateTask(taskId, {
        stage: "done",
        progress: 100,
        message: `Indexed ${saved.chunks.length} chunks (${dimensions}-d vectors)`,
        file: undefined,
      });
      appendLog(
        `Indexed ${resolvedName} (${saved.chunks.length} chunks · ${dimensions}-d vectors)`
      );
    } else {
      const now = new Date().toISOString();
      const docId = makeLocalId("doc");
      const docItem: NexusDocument = {
        id: docId,
        ownerId: guestId,
        knowledgeBaseId,
        name: resolvedName,
        fileType: check.fileType,
        sizeBytes: file.size,
        chunkCount: enrichedChunks.length,
        status: "indexed",
        contentHash,
        storagePath: "local://indexed",
        preview: extractedText.replace(/\s+/g, " ").slice(0, 360),
        createdAt: now,
        updatedAt: now,
      };
      const savedChunks: DocumentChunk[] = enrichedChunks.map((c, idx) => ({
        id: `${docId}_c${idx}`,
        ownerId: guestId,
        documentId: docId,
        documentName: resolvedName,
        knowledgeBaseId,
        chunkIndex: c.chunkIndex,
        pageNumber: c.pageNumber,
        topic: c.topic,
        text: c.text,
        embedding: c.embedding,
        tokenEstimate: c.tokenEstimate,
        createdAt: now,
      }));
      setDocuments((prev) => [docItem, ...prev]);
      setChunks((prev) => [...savedChunks, ...prev]);
      docFingerprintMapRef.current.set(fpKey, { docId, docName: resolvedName });
      updateTask(taskId, {
        stage: "done",
        progress: 100,
        message: `Indexed ${savedChunks.length} chunks (${dimensions}-d vectors)`,
        file: undefined,
      });
      appendLog(
        `Indexed ${resolvedName} (${savedChunks.length} chunks · ${dimensions}-d vectors)`
      );
    }

    return resolvedName;
  };

  const uploadDocuments = async (fileList: FileList | File[], knowledgeBaseId = "") => {
    const files = Array.from(fileList);
    if (files.length === 0) return { succeeded: 0, failed: 0, errors: [] };

    const newTasks: UploadTask[] = files.map((file) => ({
      id: makeLocalId("upl"),
      fileName: file.name,
      fileSize: file.size,
      fileType: file.name.split(".").pop()?.toUpperCase() || "FILE",
      stage: "validating",
      progress: 5,
      message: "Queued for processing...",
      knowledgeBaseId,
      file,
    }));

    setUploadTasks((prev) =>
      [...newTasks, ...prev].slice(0, Math.max(20, newTasks.length))
    );

    const existingNames = documents.map((d) => d.name);
    let succeeded = 0;
    let failed = 0;
    const errors: string[] = [];

    for (const task of newTasks) {
      if (!task.file) continue;
      try {
        const finalName = await processSingleFile(
          task.id,
          task.file,
          knowledgeBaseId,
          existingNames
        );
        existingNames.push(finalName);
        succeeded += 1;
      } catch (err) {
        failed += 1;
        errors.push(err instanceof Error ? err.message : `Failed to process ${task.fileName}`);
      }
    }

    if (succeeded > 0 && failed === 0) {
      showToast(`Indexed ${succeeded} document${succeeded > 1 ? "s" : ""} successfully`);
    } else if (succeeded > 0 && failed > 0) {
      showToast(`Indexed ${succeeded} file(s), ${failed} failed`);
    } else if (failed > 0) {
      showToast(errors[0] || "Upload failed");
    }

    return { succeeded, failed, errors };
  };

  const retryUploadTask = async (taskId: string) => {
    const task = uploadTasks.find((t) => t.id === taskId);
    if (!task || !task.file) {
      showToast("Original file is no longer available — please select the file again.");
      return;
    }
    const existingNames = documents.map((d) => d.name);
    try {
      await processSingleFile(task.id, task.file, task.knowledgeBaseId, existingNames);
      showToast(`Retry succeeded for ${task.fileName}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Retry failed");
    }
  };

  const clearUploadTasks = () => {
    setUploadTasks((prev) => prev.filter((t) => t.stage !== "done" && t.stage !== "error"));
  };

  const renameDocument = async (docItem: NexusDocument, newName: string) => {
    const clean = newName.trim().slice(0, 200);
    if (!clean) throw new Error("Document name cannot be empty.");
    if (clean === docItem.name) return;

    const docChunkIds = chunks.filter((c) => c.documentId === docItem.id).map((c) => c.id);
    if (isCloudSignedIn && user) {
      await renameDocumentAndChunks(user.uid, docItem.id, clean, docChunkIds);
    }
    const now = new Date().toISOString();
    setDocuments((prev) =>
      prev.map((d) => (d.id === docItem.id ? { ...d, name: clean, updatedAt: now } : d))
    );
    setChunks((prev) =>
      prev.map((c) => (c.documentId === docItem.id ? { ...c, documentName: clean } : c))
    );
    appendLog(`Renamed "${docItem.name}" → "${clean}"`);
    showToast(`Renamed to "${clean}"`);
  };

  const getDocumentFullText = (docId: string): string => {
    const docChunks = chunks
      .filter((c) => c.documentId === docId)
      .sort((a, b) => a.chunkIndex - b.chunkIndex);
    if (docChunks.length === 0) return "";
    let lastPage = -1;
    const pdfHasPageNumbers = /\.pdf$/i.test(docChunks[0].documentName);
    return docChunks
      .map((c) => {
        const pageNumber = pdfHasPageNumbers ? c.pageNumber : 0;
        const header =
          pageNumber > 0 && pageNumber !== lastPage
            ? `\n--- Page ${pageNumber} ---\n`
            : "\n";
        lastPage = pageNumber;
        return `${header}${c.text}`;
      })
      .join("\n")
      .trim();
  };

  const reindexDocument = async (docItem: NexusDocument) => {
    const existing = chunks
      .filter((c) => c.documentId === docItem.id)
      .sort((a, b) => a.chunkIndex - b.chunkIndex);
    if (existing.length === 0) {
      throw new Error(`No stored text found for "${docItem.name}". Re-upload the file to index it.`);
    }

    const settings = profile?.settings ?? DEFAULT_RAG_SETTINGS;
    appendLog(`Re-indexing ${docItem.name} (${existing.length} stored passages)...`);

    // Preserve page breaks during re-indexing
    const pdfHasPageNumbers = /\.pdf$/i.test(docItem.name);
    let lastPage = pdfHasPageNumbers ? existing[0].pageNumber : 0;
    const combinedText = existing
      .map((c) => {
        const pageNumber = pdfHasPageNumbers ? c.pageNumber : 0;
        const prefix = pageNumber > 0 && pageNumber !== lastPage ? `\f` : "";
        lastPage = pageNumber;
        return `${prefix}${c.text}`;
      })
      .join("\n\n");

    const drafts = splitTextIntoChunks(
      combinedText,
      settings.chunkSize || 800,
      settings.chunkOverlap ?? 120
    );
    const embedRes = await embedTextsApi(
      drafts.map((d) => d.text),
      functionsBaseUrl
    );
    const enriched = drafts.map((d, idx) => ({
      ...d,
      embedding: embedRes.embeddings[idx],
    }));

    if (isCloudSignedIn && user) {
      const refreshed = await reindexDocumentChunks({
        uid: user.uid,
        document: docItem,
        oldChunkIds: existing.map((c) => c.id),
        newChunks: enriched,
      });
      setChunks((prev) => [...refreshed, ...prev.filter((c) => c.documentId !== docItem.id)]);
      setDocuments((prev) =>
        prev.map((d) =>
          d.id === docItem.id
            ? { ...d, chunkCount: refreshed.length, updatedAt: new Date().toISOString() }
            : d
        )
      );
      appendLog(
        `Re-indexed ${docItem.name} (${refreshed.length} fresh ${embedRes.dimensions}-d vectors)`
      );
      showToast(`Re-indexed ${docItem.name} (${refreshed.length} chunks)`);
    } else {
      const now = new Date().toISOString();
      const refreshed: DocumentChunk[] = enriched.map((c, idx) => ({
        id: `${docItem.id}_re_${idx}_${Date.now()}`,
        ownerId: guestId,
        documentId: docItem.id,
        documentName: docItem.name,
        knowledgeBaseId: docItem.knowledgeBaseId,
        chunkIndex: c.chunkIndex,
        pageNumber: c.pageNumber,
        topic: c.topic,
        text: c.text,
        embedding: c.embedding,
        tokenEstimate: c.tokenEstimate,
        createdAt: now,
      }));
      setChunks((prev) => [...refreshed, ...prev.filter((c) => c.documentId !== docItem.id)]);
      setDocuments((prev) =>
        prev.map((d) =>
          d.id === docItem.id ? { ...d, chunkCount: refreshed.length, updatedAt: now } : d
        )
      );
      appendLog(
        `Re-indexed ${docItem.name} (${refreshed.length} fresh ${embedRes.dimensions}-d vectors)`
      );
      showToast(`Re-indexed ${docItem.name} (${refreshed.length} chunks)`);
    }
  };

  const removeDocument = async (docItem: NexusDocument) => {
    const docChunkIds = chunks.filter((c) => c.documentId === docItem.id).map((c) => c.id);
    if (isCloudSignedIn && user) {
      await deleteDocumentAndChunks(user.uid, docItem, docChunkIds);
    }
    for (const [k, v] of docFingerprintMapRef.current.entries()) {
      if (v.docId === docItem.id) {
        docFingerprintMapRef.current.delete(k);
      }
    }
    const hasSameNameDoc = documents.some(
      (d) => d.id !== docItem.id && d.name.toLowerCase() === docItem.name.toLowerCase()
    );
    setDocuments((prev) => prev.filter((d) => d.id !== docItem.id));
    setChunks((prev) => prev.filter((c) => c.documentId !== docItem.id));
    setCollections((prev) =>
      prev.map((c) => ({
        ...c,
        documentIds: c.documentIds.filter((id) => id !== docItem.id),
      }))
    );
    if (!hasSameNameDoc) {
      setCitations((prev) =>
        prev.filter((cit) => cit.documentName.toLowerCase() !== docItem.name.toLowerCase())
      );
    }
    appendLog(`Deleted "${docItem.name}" and ${docChunkIds.length} associated vectors/chunks`);
    showToast(`Deleted ${docItem.name}`);
  };

  const updateProfileDisplayName = async (displayName: string) => {
    const clean = displayName.trim().slice(0, 120);
    if (!clean) throw new Error("Display name cannot be empty.");
    if (isCloudSignedIn && user) {
      await updateDisplayName(clean);
      await updateUserProfilePatch(user.uid, { displayName: clean });
    }
    setProfile((prev) => (prev ? { ...prev, displayName: clean } : prev));
    showToast("Profile updated");
  };

  const searchResearchLab = async (
    queryText: string,
    knowledgeBaseId?: string
  ): Promise<RetrievalHit[]> => {
    const clean = queryText.trim();
    if (!clean) return [];
    const bundledChunks = knowledgeBaseId
      ? []
      : (await getBundledDocumentCorpus(
          profile?.settings.chunkSize ?? DEFAULT_RAG_SETTINGS.chunkSize,
          profile?.settings.chunkOverlap ?? DEFAULT_RAG_SETTINGS.chunkOverlap
        )).chunks;
    const searchChunks = [...chunks, ...bundledChunks];
    if (searchChunks.length === 0) {
      throw new Error("No indexed documents yet. Upload a PDF, DOCX, TXT, MD, or CSV file first.");
    }
    const settings = profile?.settings ?? DEFAULT_RAG_SETTINGS;
    let queryEmbedding: number[] = [];
    if (chunks.length > 0) {
      appendLog(`Embedding search query "${clean.slice(0, 42)}"...`);
      const { embeddings } = await embedQueriesWithCache([clean]);
      queryEmbedding = embeddings[0] ?? [];
    } else {
      appendLog("Searching shared PDFs with local text relevance...");
    }

    const hits = rankChunksByVector({
      query: clean,
      queryEmbedding,
      chunks: searchChunks,
      topK: Math.max(6, settings.topK),
      minScore: Math.min(0.15, settings.minScore),
      hybridSearch: settings.hybridSearch || bundledChunks.length > 0,
      reranking: settings.reranking,
      knowledgeBaseId,
    });
    appendLog(`Vector search returned ${hits.length} ranked passages`);
    return hits;
  };

  const askRag = async (
    question: string,
    options?: { saveToConversation?: boolean; knowledgeBaseId?: string; collectionId?: string }
  ) => {
    const clean = question.trim();
    if (!clean) throw new Error("Enter a question first.");
    if (clean.length > 4000) {
      throw new Error("Question is too long (maximum 4,000 characters).");
    }
    if (inFlightAskRef.current) {
      throw new Error("An answer is already being generated. Wait or click Stop first.");
    }

    inFlightAskRef.current = true;
    const controller = new AbortController();
    activeAbortRef.current = controller;
    setIsStreaming(true);
    setStreamingText("");
    setStreamingQuestion(clean);

    const startedAt = performance.now();
    const settings = profile?.settings ?? DEFAULT_RAG_SETTINGS;

    try {
      // Preserve conversation history ONLY from the active conversation thread
      const threadHistory =
        options?.saveToConversation !== false
          ? messages.slice(-6).map((m) => ({ role: m.role, content: m.content }))
          : [];

      const initialProcessed = processUserQuery({
        question: clean,
        history: threadHistory,
        documents: documents.map((d) => ({ id: d.id, name: d.name })),
        baseTopK: settings.topK,
      });
      let bundledCorpus: BundledDocumentCorpus = { documents: [], chunks: [] };
      if (
        initialProcessed.intent !== "general_chat" &&
        !options?.knowledgeBaseId &&
        !options?.collectionId
      ) {
        try {
          bundledCorpus = await getBundledDocumentCorpus(
            settings.chunkSize,
            settings.chunkOverlap
          );
          appendLog(`Loaded ${bundledCorpus.documents.length} shared PDF(s) for retrieval`);
        } catch (bundleErr) {
          const bundleError =
            bundleErr instanceof Error ? bundleErr : new Error("Unable to load shared PDFs.");
          appendLog(`Shared PDF retrieval unavailable: ${bundleError.message}`);
          if (chunks.length === 0) {
            showToast(`Could not load shared PDFs for grounded answers: ${bundleError.message}`);
            throw bundleError;
          }
          showToast("Shared PDFs could not be loaded; searching your indexed documents only.");
        }
      }

      const queryDocuments = [...documents, ...bundledCorpus.documents];
      const retrievalChunks = [...chunks, ...bundledCorpus.chunks];

      // Stage 1: Intelligent Query Processing (intent, follow-up resolution, sub-queries, doc mentions)
      const processed = processUserQuery({
        question: clean,
        history: threadHistory,
        documents: queryDocuments.map((d) => ({ id: d.id, name: d.name })),
        baseTopK: settings.topK,
      });

      const embedStart = performance.now();
      let queryEmbedding: number[] = [];
      let subQueryEmbeddings: number[][] = [];
      const directChatIntents = new Set([
        "general_chat",
        "coding",
        "writing",
        "data_analysis",
        "study",
        "mcq",
      ]);
      const isDirectIntent = directChatIntents.has(processed.intent);
      const bundledDocumentIds = new Set(bundledCorpus.documents.map((d) => d.id));
      let hasRelevantBundledDocument =
        processed.mentionedDocumentIds.some((id) => bundledDocumentIds.has(id));
      if (
        isDirectIntent &&
        !hasRelevantBundledDocument &&
        bundledCorpus.chunks.length > 0
      ) {
        hasRelevantBundledDocument = hasRelevantBundledPassage(
          processed.processedQuery,
          bundledCorpus.chunks
        );
      }
      const isDirectChat = isDirectIntent && !hasRelevantBundledDocument;
      if (retrievalChunks.length === 0 || isDirectChat) {
        appendLog(
          isDirectChat
            ? `Direct Gemini chat mode [${processed.intent}]`
            : "General AI chat mode (no uploaded documents)"
        );
      } else if (chunks.length === 0 && bundledCorpus.chunks.length > 0) {
        appendLog("Searching shared PDFs with local text relevance");
      } else {
        try {
          const { embeddings, clientCacheHits } = await embedQueriesWithCache(
            processed.subQueries,
            controller.signal
          );
          queryEmbedding = embeddings[0] ?? [];
          subQueryEmbeddings = embeddings.slice(1);
          appendLog(
            clientCacheHits > 0
              ? `Query embedding ready (${clientCacheHits}/${processed.subQueries.length} cached) [${processed.intent}]`
              : `Embedded ${processed.subQueries.length} query vector(s) [${processed.intent}]`
          );
        } catch (embedErr) {
        if (isAbortErr(embedErr)) {
          return {
            answer: "",
            hits: [],
            groundedScore: 0,
            latencyMs: Math.round(performance.now() - startedAt),
            notFound: false,
            cancelled: true,
          };
        }
        if (isDeveloperDebugAvailable) {
          setLastDebugTrace({
            timestamp: new Date().toISOString(),
            originalQuestion: clean,
            processedQuery: processed.processedQuery,
            subQueries: processed.subQueries,
            intent: processed.intent,
            isFollowUp: processed.isFollowUp,
            retrievedDocuments: [],
            candidates: [],
            finalContext: "",
            model: settings.llmModel,
            embeddingMs: Math.round(performance.now() - embedStart),
            retrievalMs: 0,
            rerankMs: 0,
            generationMs: 0,
            totalLatencyMs: Math.round(performance.now() - startedAt),
            notFound: true,
            error: embedErr instanceof Error ? embedErr.message : "Embedding failed",
          });
        }
        throw embedErr;
      }
      }
      const embeddingMs = Math.round(performance.now() - embedStart);

      // Stage 2: Hybrid Semantic + BM25 Retrieval + Sub-Query Balancing + MMR Deduplication
      const retrievalStart = performance.now();
      const allowedDocumentIds = options?.collectionId
        ? collections.find((c) => c.id === options.collectionId)?.documentIds ?? []
        : undefined;

      const candidateHits = isDirectChat
        ? []
        : rankChunksByVector({
            query: processed.processedQuery,
            queryEmbedding,
            subQueryEmbeddings,
            chunks: retrievalChunks,
            topK: processed.recommendedTopK,
            minScore: settings.minScore,
            hybridSearch: settings.hybridSearch || bundledCorpus.chunks.length > 0,
            reranking: settings.reranking,
            knowledgeBaseId: options?.knowledgeBaseId,
            allowedDocumentIds,
            preferredDocumentIds: processed.mentionedDocumentIds,
            intent: processed.intent,
          });
      const retrievalMs = Math.round(performance.now() - retrievalStart);

      appendLog(
        `Retrieved ${candidateHits.length} candidate passage(s) in ${retrievalMs} ms (best ${
          candidateHits[0] ? candidateHits[0].combinedScore.toFixed(3) : "0.000"
        })`
      );

      // Stage 3 & 4: Server-Side Semantic Reranking + Live Token-by-Token SSE Streaming
      const ragPayload = {
        question: clean,
        processedQuery: processed.processedQuery,
        intent: processed.intent,
        hits: candidateHits,
        strictGrounding: settings.strictGrounding,
        longContext: settings.longContext,
        citationsEnabled: settings.citations,
        reranking: settings.reranking,
        availableDocNames: isDirectChat
          ? []
          : Array.from(new Set(queryDocuments.map((d) => d.name))),
        history: processed.relevantHistory,
        includeDebug: isDeveloperDebugAvailable,
      };

      let apiRes;
      let receivedAnyDelta = false;
      try {
        apiRes = await streamRagAnswerApi(
          ragPayload,
          {
            signal: controller.signal,
            onDelta: (_delta, accumulated) => {
              receivedAnyDelta = true;
              setStreamingText(accumulated);
            },
          },
          functionsBaseUrl
        );
      } catch (genErr) {
        if (isAbortErr(genErr) || controller.signal.aborted) {
          return {
            answer: "",
            hits: [],
            groundedScore: 0,
            latencyMs: Math.round(performance.now() - startedAt),
            notFound: false,
            cancelled: true,
          };
        }

        // Fallback to non-streaming endpoint ONLY if streaming endpoint wasn't reachable before first token
        const msg = genErr instanceof Error ? genErr.message : "";
        if (!receivedAnyDelta && /HTTP 404|HTTP 405/i.test(msg)) {
          apiRes = await generateRagAnswerApi(ragPayload, functionsBaseUrl, controller.signal);
        } else {
          if (isDeveloperDebugAvailable) {
            setLastDebugTrace({
              timestamp: new Date().toISOString(),
              originalQuestion: clean,
              processedQuery: processed.processedQuery,
              subQueries: processed.subQueries,
              intent: processed.intent,
              isFollowUp: processed.isFollowUp,
              retrievedDocuments: Array.from(new Set(candidateHits.map((h) => h.documentName))),
              candidates: candidateHits.map((h) => ({
                citationNumber: h.citationNumber,
                documentName: h.documentName,
                pageNumber: h.pageNumber,
                chunkIndex: h.chunkIndex,
                semanticScore: h.semanticScore,
                lexicalScore: h.lexicalScore,
                combinedScore: h.combinedScore,
                kept: false,
                text: h.text,
              })),
              finalContext: "",
              model: settings.llmModel,
              embeddingMs,
              retrievalMs,
              rerankMs: 0,
              generationMs: 0,
              totalLatencyMs: Math.round(performance.now() - startedAt),
              notFound: true,
              error: genErr instanceof Error ? genErr.message : "Generation failed",
            });
          }
          throw genErr;
        }
      }

      // Align citations 100% with the server's reranked & pruned passage numbering
      const effectiveHits =
        Array.isArray(apiRes.rankedHits) && apiRes.rankedHits.length > 0
          ? apiRes.rankedHits
          : candidateHits;

      const usedSet = new Set(apiRes.usedCitationNumbers ?? []);
      const verifiedHits = apiRes.notFound
        ? []
        : usedSet.size > 0
        ? effectiveHits.filter((h) => usedSet.has(h.citationNumber))
        : apiRes.intent === "ambiguous"
        ? []
        : effectiveHits;

      const totalLatencyMs = Math.round(performance.now() - startedAt);

      if (isDeveloperDebugAvailable) {
        setLastDebugTrace({
          timestamp: new Date().toISOString(),
          originalQuestion: clean,
          processedQuery: processed.processedQuery,
          subQueries: processed.subQueries,
          intent: processed.intent,
          isFollowUp: processed.isFollowUp,
          retrievedDocuments: Array.from(new Set(candidateHits.map((h) => h.documentName))),
          candidates:
            apiRes.debug?.candidates ??
            effectiveHits.map((h) => ({
              citationNumber: h.citationNumber,
              documentName: h.documentName,
              pageNumber: h.pageNumber,
              chunkIndex: h.chunkIndex,
              semanticScore: h.semanticScore,
              lexicalScore: h.lexicalScore,
              combinedScore: h.combinedScore,
              rerankScore: h.rerankScore,
              kept: true,
              reason: h.rerankReason,
              text: h.text,
            })),
          finalContext: apiRes.debug?.finalContext ?? "",
          model: apiRes.model,
          embeddingMs,
          retrievalMs,
          rerankMs: apiRes.rerankMs ?? 0,
          ttftMs: apiRes.ttftMs,
          generationMs: apiRes.generationMs,
          totalLatencyMs,
          notFound: apiRes.notFound,
        });
      }

      const sourceRefs = verifiedHits.map((h) => ({
        citationNumber: h.citationNumber,
        documentId: h.documentId,
        documentName: h.documentName,
        pageNumber: h.pageNumber,
        score: h.rerankScore ?? h.combinedScore,
        snippet: h.text.slice(0, 420),
      }));
      const sourceLabels = verifiedHits.map(
        (h) => `${h.documentName}${h.pageNumber > 0 ? ` · p.${h.pageNumber}` : ""}`
      );
      const now = new Date().toISOString();

      if (isCloudSignedIn && user) {
        if (options?.saveToConversation !== false) {
          let convId = activeConversationId;
          let nextCount = messages.length;
          if (!convId) {
            const newConv = await createConversation(user.uid, clean.slice(0, 80));
            setConversations((prev) => [newConv, ...prev]);
            convId = newConv.id;
            setActiveConversationId(convId);
            nextCount = 0;
          }

          const userMsg = await appendChatMessage({
            uid: user.uid,
            convId,
            role: "user",
            content: clean,
            groundedScore: 100,
            latencyMs: 0,
            sources: [],
            nextMessageCount: nextCount + 1,
          });

          const assistantMsg = await appendChatMessage({
            uid: user.uid,
            convId,
            role: "assistant",
            content: apiRes.answer,
            groundedScore: apiRes.groundedScore,
            latencyMs: totalLatencyMs,
            sources: sourceRefs,
            nextMessageCount: nextCount + 2,
          });

          setMessages((prev) => [...prev, userMsg, assistantMsg]);
        }

        const savedLog = await saveQueryLogDoc(user.uid, {
          question: clean,
          groundedScore: apiRes.groundedScore,
          latencyMs: totalLatencyMs,
          sourceLabels,
        });
        setQueryLogs((prev) => [savedLog, ...prev]);

        if (!apiRes.notFound && verifiedHits.length > 0) {
          const seenKeys = new Set<string>();
          const newCits: CitationRecord[] = [];
          for (const h of verifiedHits.slice(0, 4)) {
            const key = `${h.documentId}:${h.pageNumber}:${h.chunkIndex}`;
            if (seenKeys.has(key)) continue;
            seenKeys.add(key);
            const savedCit = await saveCitationDoc(user.uid, {
              question: clean,
              documentName: h.documentName,
              pageNumber: h.pageNumber,
              snippet: h.text.slice(0, 800),
              score: h.combinedScore,
            });
            newCits.push(savedCit);
          }
          if (newCits.length > 0) {
            setCitations((prev) => [...newCits, ...prev]);
          }
        }
      } else {
        if (options?.saveToConversation !== false) {
          let convId = activeConversationId;
          if (!convId) {
            const newConv: Conversation = {
              id: makeLocalId("conv"),
              ownerId: guestId,
              title: clean.slice(0, 80),
              messageCount: 0,
              createdAt: now,
              updatedAt: now,
            };
            setConversations((prev) => [newConv, ...prev]);
            convId = newConv.id;
            setActiveConversationId(convId);
          }
          const userMsg: ChatMessage = {
            id: makeLocalId("msg"),
            ownerId: guestId,
            role: "user",
            content: clean,
            groundedScore: 100,
            latencyMs: 0,
            sources: [],
            createdAt: now,
          };
          const assistantMsg: ChatMessage = {
            id: makeLocalId("msg"),
            ownerId: guestId,
            role: "assistant",
            content: apiRes.answer,
            groundedScore: apiRes.groundedScore,
            latencyMs: totalLatencyMs,
            sources: sourceRefs,
            createdAt: now,
          };
          const nextList = [...messages, userMsg, assistantMsg];
          setMessages(nextList);
          const resolvedConvId = convId;
          setGuestMessagesByConv((prev) => ({
            ...prev,
            [resolvedConvId]: nextList,
          }));
          setConversations((prev) =>
            prev.map((c) =>
              c.id === resolvedConvId
                ? { ...c, messageCount: nextList.length, updatedAt: now }
                : c
            )
          );
        }

        const savedLog: QueryLog = {
          id: makeLocalId("qlog"),
          ownerId: guestId,
          question: clean,
          groundedScore: apiRes.groundedScore,
          latencyMs: totalLatencyMs,
          sourceLabels,
          createdAt: now,
        };
        setQueryLogs((prev) => [savedLog, ...prev]);

        if (!apiRes.notFound && verifiedHits.length > 0) {
          const seenKeys = new Set<string>();
          const newCits: CitationRecord[] = [];
          for (const h of verifiedHits.slice(0, 4)) {
            const key = `${h.documentId}:${h.pageNumber}:${h.chunkIndex}`;
            if (seenKeys.has(key)) continue;
            seenKeys.add(key);
            newCits.push({
              id: makeLocalId("cit"),
              ownerId: guestId,
              question: clean,
              documentName: h.documentName,
              pageNumber: h.pageNumber,
              snippet: h.text.slice(0, 800),
              score: h.combinedScore,
              createdAt: now,
            });
          }
          if (newCits.length > 0) {
            setCitations((prev) => [...newCits, ...prev]);
          }
        }
      }

      const ttftLabel = apiRes.ttftMs ? ` · TTFT ${apiRes.ttftMs} ms` : "";
      appendLog(
        apiRes.notFound
          ? `No supporting passage found (${totalLatencyMs} ms)`
          : `Grounded answer streamed (${apiRes.groundedScore}% · ${verifiedHits.length} source(s)${ttftLabel} · ${totalLatencyMs} ms)`
      );

      return {
        answer: apiRes.answer,
        hits: verifiedHits,
        groundedScore: apiRes.groundedScore,
        latencyMs: totalLatencyMs,
        ttftMs: apiRes.ttftMs,
        notFound: apiRes.notFound,
      };
    } finally {
      if (activeAbortRef.current === controller) {
        activeAbortRef.current = null;
      }
      inFlightAskRef.current = false;
      setIsStreaming(false);
      setStreamingText("");
      setStreamingQuestion(null);
    }
  };

  const createKnowledgeBase = async (name: string, description: string) => {
    if (isCloudSignedIn && user) {
      const kb = await createKnowledgeBaseDoc(user.uid, name, description);
      setKnowledgeBases((prev) => [kb, ...prev]);
      showToast(`Knowledge base "${kb.name}" created`);
    } else {
      const kb: KnowledgeBase = {
        id: makeLocalId("kb"),
        ownerId: guestId,
        name: name.trim(),
        description: description.trim(),
        createdAt: new Date().toISOString(),
      };
      setKnowledgeBases((prev) => [kb, ...prev]);
      showToast(`Knowledge base "${kb.name}" created`);
    }
  };

  const deleteKnowledgeBase = async (kbId: string) => {
    if (isCloudSignedIn && user) {
      await deleteKnowledgeBaseDoc(user.uid, kbId);
    }
    setKnowledgeBases((prev) => prev.filter((k) => k.id !== kbId));
    showToast("Knowledge base removed");
  };

  const createCollection = async (name: string) => {
    if (isCloudSignedIn && user) {
      const col = await createCollectionDoc(user.uid, name);
      setCollections((prev) => [col, ...prev]);
      showToast(`Collection "${col.name}" created`);
    } else {
      const now = new Date().toISOString();
      const col: DocumentCollection = {
        id: makeLocalId("col"),
        ownerId: guestId,
        name: name.trim(),
        documentIds: [],
        createdAt: now,
        updatedAt: now,
      };
      setCollections((prev) => [col, ...prev]);
      showToast(`Collection "${col.name}" created`);
    }
  };

  const updateCollectionDocuments = async (colId: string, docIds: string[]) => {
    if (isCloudSignedIn && user) {
      await updateCollectionDoc(user.uid, colId, docIds);
    }
    setCollections((prev) =>
      prev.map((c) =>
        c.id === colId ? { ...c, documentIds: docIds, updatedAt: new Date().toISOString() } : c
      )
    );
  };

  const deleteCollection = async (colId: string) => {
    if (isCloudSignedIn && user) {
      await deleteCollectionDoc(user.uid, colId);
    }
    setCollections((prev) => prev.filter((c) => c.id !== colId));
    showToast("Collection deleted");
  };

  const generateStudyDeck = async (title?: string): Promise<StudyDeck> => {
    const settings = profile?.settings ?? DEFAULT_RAG_SETTINGS;
    let bundledChunks: DocumentChunk[] = [];
    try {
      const bundledCorpus = await getBundledDocumentCorpus(
        settings.chunkSize,
        settings.chunkOverlap
      );
      bundledChunks = bundledCorpus.chunks;
    } catch (err) {
      if (chunks.length === 0) {
        throw err;
      }
      const message = err instanceof Error ? err.message : "Unable to load shared PDFs.";
      appendLog(`Shared PDFs unavailable for Study Assistant: ${message}`);
      showToast("Shared PDFs could not be loaded; generating from your uploaded documents.");
    }

    const samplePassages = selectStudyPassages([...chunks, ...bundledChunks]);
    if (samplePassages.length === 0) {
      throw new Error("No readable document passages are available for Study Assistant.");
    }
    appendLog(`Generating AI flashcards & quiz from ${samplePassages.length} document passages...`);
    const res = await generateStudyCardsApi(
      { passages: samplePassages, count: 6 },
      functionsBaseUrl
    );
    if (res.cards.length === 0) {
      throw new Error("The AI did not return any study cards. Try generating the deck again.");
    }
    const deckTitle = title || `Study Deck (${new Date().toLocaleDateString()})`;

    if (isCloudSignedIn && user) {
      const deck = await saveStudyDeckDoc(user.uid, deckTitle, res.cards);
      setStudyDecks((prev) => [deck, ...prev]);
      appendLog(`Saved study deck "${deck.title}" (${deck.cards.length} cards)`);
      showToast(`Generated ${deck.cards.length} study cards`);
      return deck;
    }

    const deck: StudyDeck = {
      id: makeLocalId("deck"),
      ownerId: guestId,
      title: deckTitle,
      cards: res.cards,
      createdAt: new Date().toISOString(),
    };
    setStudyDecks((prev) => [deck, ...prev]);
    appendLog(`Saved study deck "${deck.title}" (${deck.cards.length} cards)`);
    showToast(`Generated ${deck.cards.length} study cards`);
    return deck;
  };

  const inviteTeamMember = async (
    name: string,
    email: string,
    role: TeamMember["role"] = "Invited"
  ) => {
    if (isCloudSignedIn && user) {
      const member = await addTeamMemberDoc(user.uid, name, email, role);
      setTeamMembers((prev) => [...prev, member]);
      showToast(`Added ${member.email} to workspace directory`);
    } else {
      const now = new Date().toISOString();
      const member: TeamMember = {
        id: makeLocalId("tm"),
        ownerId: guestId,
        name: name.trim(),
        email: email.trim(),
        role,
        createdAt: now,
        updatedAt: now,
      };
      setTeamMembers((prev) => [...prev, member]);
      showToast(`Added ${member.email} to workspace directory`);
    }
  };

  const updateMemberRole = async (memberId: string, role: TeamMember["role"]) => {
    if (isCloudSignedIn && user) {
      await updateTeamMemberRoleDoc(user.uid, memberId, role);
    }
    setTeamMembers((prev) =>
      prev.map((m) => (m.id === memberId ? { ...m, role, updatedAt: new Date().toISOString() } : m))
    );
    showToast("Role updated");
  };

  const removeMember = async (memberId: string) => {
    if (isCloudSignedIn && user) {
      await removeTeamMemberDoc(user.uid, memberId);
    }
    setTeamMembers((prev) => prev.filter((m) => m.id !== memberId));
    showToast("Team member removed");
  };

  const updateSettings = async (next: RagSettings) => {
    if (isCloudSignedIn && user) {
      await updateUserProfilePatch(user.uid, { settings: next });
    }
    setProfile((prev) => (prev ? { ...prev, settings: next } : prev));
    showToast("Settings saved");
  };

  const updateIntegration = async (name: string, cfg: IntegrationConfig) => {
    const next = { ...(profile?.integrations ?? DEFAULT_INTEGRATIONS), [name]: cfg };
    if (isCloudSignedIn && user) {
      await updateUserProfilePatch(user.uid, { integrations: next });
    }
    setProfile((prev) => (prev ? { ...prev, integrations: next } : prev));
    showToast(`${name} preferences updated`);
  };

  const updateAutomations = async (next: AutomationRules) => {
    if (isCloudSignedIn && user) {
      await updateUserProfilePatch(user.uid, { automations: next });
    }
    setProfile((prev) => (prev ? { ...prev, automations: next } : prev));
    showToast("Automation rules saved");
  };

  const runAutomationNow = async (): Promise<string[]> => {
    const rules = profile?.automations ?? DEFAULT_AUTOMATIONS;
    const lines: string[] = [];
    const ts = new Date().toLocaleTimeString();

    const embeddedCount = chunks.filter((c) => Array.isArray(c.embedding) && c.embedding.length > 0).length;
    const missingEmbeddings = chunks.length - embeddedCount;

    lines.push(
      `${ts} · Audited ${documents.length} document(s), ${chunks.length} chunk(s) (${embeddedCount} embedded)`
    );

    if (rules.autoIndex) {
      lines.push(
        documents.length > 0
          ? `${ts} · Auto-index active: ${documents.filter((d) => d.status === "indexed").length}/${documents.length} indexed`
          : `${ts} · Auto-index active (no documents uploaded yet)`
      );
    } else {
      lines.push(`${ts} · Auto-index rule is currently disabled`);
    }

    if (rules.reembedOnEdit) {
      if (missingEmbeddings > 0) {
        lines.push(`${ts} · Found ${missingEmbeddings} chunk(s) without vectors — re-index affected docs`);
      } else if (chunks.length > 0) {
        const dims = chunks[0].embedding.length;
        lines.push(`${ts} · Embedding integrity verified (${dims}-d vectors on 100% of chunks)`);
      } else {
        lines.push(`${ts} · Embedding check skipped (0 chunks stored)`);
      }
    }

    if (rules.weeklyDigest) {
      if (chunks.length > 0) {
        const deck = await generateStudyDeck(`Study Digest (${new Date().toLocaleDateString()})`);
        lines.push(`${ts} · Generated study digest deck (${deck.cards.length} cards)`);
      } else {
        lines.push(`${ts} · Study digest skipped (upload documents first)`);
      }
    }

    lines.forEach((l) => appendLog(l));
    showToast("Automation audit completed");
    return lines;
  };

  return (
    <NexusDataContext.Provider
      value={{
        loading,
        isGuestMode,
        guestId,
        engineHealth,
        profile,
        documents,
        chunks,
        conversations,
        activeConversationId,
        messages,
        knowledgeBases,
        collections,
        citations,
        queryLogs,
        teamMembers,
        studyDecks,
        pipelineLogs,
        uploadTasks,
        isStreaming,
        streamingText,
        streamingQuestion,
        isDeveloperDebugAvailable,
        lastDebugTrace,
        toastMessage,
        showToast,
        refreshAll,
        checkEngineHealth,
        cancelActiveQuery,
        selectConversation,
        startNewConversation,
        deleteConversation,
        uploadDocuments,
        retryUploadTask,
        clearUploadTasks,
        renameDocument,
        getDocumentFullText,
        reindexDocument,
        removeDocument,
        updateProfileDisplayName,
        askRag,
        searchResearchLab,
        createKnowledgeBase,
        deleteKnowledgeBase,
        createCollection,
        updateCollectionDocuments,
        deleteCollection,
        generateStudyDeck,
        inviteTeamMember,
        updateMemberRole,
        removeMember,
        updateSettings,
        updateIntegration,
        updateAutomations,
        runAutomationNow,
      }}
    >
      {children}
    </NexusDataContext.Provider>
  );
};

export function useNexusData(): NexusDataContextValue {
  const ctx = useContext(NexusDataContext);
  if (!ctx) throw new Error("useNexusData must be used inside NexusDataProvider");
  return ctx;
}
