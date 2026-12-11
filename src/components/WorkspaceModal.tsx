import React, { useEffect, useRef, useState } from "react";
import {
  X,
  Upload,
  Trash2,
  Send,
  Plus,
  Search,
  Sparkles,
  Copy,
  Check,
  Download,
  RefreshCw,
  Loader2,
  Play,
  AlertCircle,
  BookOpen,
  Eye,
  Pencil,
  RotateCcw,
  FileText,
  Square,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import {
  DEFAULT_AUTOMATIONS,
  DEFAULT_RAG_SETTINGS,
  type FeatureId,
  type NexusDocument,
  type RagSettings,
  type RetrievalHit,
  type TeamMember,
} from "../types/nexus";
import { useAuth } from "../contexts/AuthContext";
import { isFirebaseConfigured } from "../config/firebase";
import { useNexusData } from "../contexts/NexusDataContext";
import { checkApiHealth } from "../services/apiClient";
import { NEXUS_FEATURES } from "../utils/featureCatalog";
import { CitedMarkdown } from "./CitedMarkdown";
import { RagDebugPanel } from "./RagDebugPanel";
import { formatBytes, hasSourcePage } from "../utils/ragMath";
import { BUNDLED_PDF_FILES } from "../data/bundledPdfs";
import {
  getAvailableDocumentCount,
  getBundledDocumentNames,
} from "../services/bundledDocuments";

interface WorkspaceModalProps {
  activeFeature: FeatureId | null;
  onSelectFeature: (feature: FeatureId) => void;
  onClose: () => void;
}

const VERCEL_API_ENDPOINTS = [
  { method: "GET", path: "/api/health", desc: "Public health, Gemini, streaming, and vector store readiness check" },
  { method: "POST", path: "/api/extract-document", desc: "Validated PDF, DOCX, TXT, MD, CSV extraction (3 MB max)" },
  { method: "POST", path: "/api/embed", desc: "Gemini vector embeddings with LRU cache (gemini-embedding-001)" },
  { method: "POST", path: "/api/rag/stream", desc: "Real-time SSE token-by-token streaming grounded RAG responses" },
  { method: "POST", path: "/api/rag/generate", desc: "Strictly grounded RAG generation with verified [n] citations" },
  { method: "POST", path: "/api/study/generate", desc: "AI flashcards & quiz deck synthesis from uploaded passages" },
];

const INTEGRATIONS_LIST = [
  { name: "Google Drive", desc: "Import PDFs and Docs directly from Google Drive via OAuth." },
  { name: "Notion", desc: "Sync Notion pages and databases into your knowledge base." },
  { name: "Slack", desc: "Index channel threads and team documentation." },
  { name: "GitHub", desc: "Pull Markdown documentation and READMEs from repositories." },
];

export const WorkspaceModal: React.FC<WorkspaceModalProps> = ({
  activeFeature,
  onSelectFeature,
  onClose,
}) => {
  const { user, isEmailVerified, setAuthModalOpen, logout } = useAuth();
  const {
    isGuestMode,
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
    uploadTasks,
    isStreaming,
    streamingText,
    streamingQuestion,
    isDeveloperDebugAvailable,
    lastDebugTrace,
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
    updateAutomations,
    runAutomationNow,
    showToast,
  } = useNexusData();

  // Feature-local UI states
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [selectedKbId, setSelectedKbId] = useState("");
  const [selectedColId, setSelectedColId] = useState("");
  const [chatInput, setChatInput] = useState("");
  const [chatBusy, setChatBusy] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const [activeMsgCite, setActiveMsgCite] = useState<{ msgId: string; citeNum: number } | null>(null);

  const [uploadBusy, setUploadBusy] = useState(false);
  const [uploadErr, setUploadErr] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [docSearch, setDocSearch] = useState("");
  const [docTypeFilter, setDocTypeFilter] = useState<string>("ALL");
  const [docDateFilter, setDocDateFilter] = useState<"ALL" | "TODAY" | "7D" | "30D">("ALL");
  const [docPage, setDocPage] = useState(1);
  const DOCS_PER_PAGE = 12;
  const [reindexingId, setReindexingId] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [previewDocId, setPreviewDocId] = useState<string | null>(null);
  const chatScrollRef = useRef<HTMLDivElement | null>(null);

  const [kbName, setKbName] = useState("");
  const [kbDesc, setKbDesc] = useState("");
  const [chunkFilterDocId, setChunkFilterDocId] = useState("");

  const [labQuery, setLabQuery] = useState("");
  const [labHits, setLabHits] = useState<RetrievalHit[]>([]);
  const [labBusy, setLabBusy] = useState(false);
  const [labErr, setLabErr] = useState<string | null>(null);

  const [studyMode, setStudyMode] = useState<"cards" | "quiz">("cards");
  const [studyBusy, setStudyBusy] = useState(false);
  const [flippedMap, setFlippedMap] = useState<Record<number, boolean>>({});
  const [quizAnswers, setQuizAnswers] = useState<Record<number, string>>({});

  const [colName, setColName] = useState("");
  const [citSearch, setCitSearch] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [profileName, setProfileName] = useState(
    profile?.displayName || user?.displayName || ""
  );
  const [savingProfile, setSavingProfile] = useState(false);

  const [memberName, setMemberName] = useState("");
  const [memberEmail, setMemberEmail] = useState("");
  const [memberRole, setMemberRole] = useState<TeamMember["role"]>("Editor");

  const [healthResult, setHealthResult] = useState<string | null>(null);
  const [healthBusy, setHealthBusy] = useState(false);

  const [autoLog, setAutoLog] = useState<string[]>([]);
  const [autoBusy, setAutoBusy] = useState(false);

  const [draftSettings, setDraftSettings] = useState<RagSettings>(
    profile?.settings ?? DEFAULT_RAG_SETTINGS
  );
  const [savingSettings, setSavingSettings] = useState(false);

  useEffect(() => {
    if (profile?.settings) {
      setDraftSettings({ ...DEFAULT_RAG_SETTINGS, ...profile.settings });
    }
    setProfileName(profile?.displayName || user?.displayName || "");
  }, [profile?.settings, profile?.displayName, user?.displayName]);

  useEffect(() => {
    if (!activeFeature) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (previewDocId) {
          setPreviewDocId(null);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [activeFeature, previewDocId, onClose]);

  useEffect(() => {
    setDocPage(1);
  }, [docSearch, docTypeFilter, docDateFilter]);

  useEffect(() => {
    if (activeFeature === "chat" && chatScrollRef.current) {
      chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight;
    }
  }, [activeFeature, messages.length, streamingText, isStreaming]);

  if (!activeFeature) return null;

  const featureMeta = NEXUS_FEATURES.find((f) => f.id === activeFeature) || NEXUS_FEATURES[0];

  const openDocumentPreview = (docIdOrName: string) => {
    const found =
      documents.find((d) => d.id === docIdOrName) ||
      documents.find((d) => d.name.toLowerCase() === docIdOrName.toLowerCase());
    if (!found) {
      showToast("Source document was deleted or is no longer in your library.");
      return;
    }
    setPreviewDocId(found.id);
    onSelectFeature("docs");
  };

  const handleDownloadExtractedText = (docItem: NexusDocument) => {
    const text = getDocumentFullText(docItem.id) || docItem.preview;
    const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    const baseName = docItem.name.replace(/\.[^.]+$/, "");
    a.download = `${baseName}-extracted.txt`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast(`Downloaded extracted text for "${docItem.name}"`);
  };

  const submitChatMessage = async () => {
    const trimmed = chatInput.trim();
    if (!trimmed || chatBusy || isStreaming) return;
    setChatBusy(true);
    setChatError(null);
    setChatInput("");
    try {
      const res = await askRag(trimmed, {
        saveToConversation: true,
        knowledgeBaseId: selectedKbId || undefined,
        collectionId: selectedColId || undefined,
      });
      if (res.cancelled) {
        setChatInput(trimmed);
      }
    } catch (err) {
      setChatError(err instanceof Error ? err.message : "Failed to answer question.");
      setChatInput(trimmed);
    } finally {
      setChatBusy(false);
    }
  };

  const handleChatSend = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitChatMessage();
  };

  const regenerateResponse = async (question: string) => {
    if (!question || chatBusy || isStreaming) return;
    setChatBusy(true);
    setChatError(null);
    try {
      await askRag(question, {
        saveToConversation: true,
        knowledgeBaseId: selectedKbId || undefined,
        collectionId: selectedColId || undefined,
      });
    } catch (err) {
      setChatError(err instanceof Error ? err.message : "Failed to regenerate answer.");
    } finally {
      setChatBusy(false);
    }
  };

  const handleFilesSelected = async (files: FileList | File[]) => {
    if (files.length === 0) return;
    setUploadBusy(true);
    setUploadErr(null);
    try {
      const summary = await uploadDocuments(files, selectedKbId);
      if (summary.failed > 0 && summary.errors.length > 0) {
        setUploadErr(summary.errors.join(" · "));
      }
    } catch (err) {
      setUploadErr(err instanceof Error ? err.message : "Upload failed.");
    } finally {
      setUploadBusy(false);
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    await handleFilesSelected(files);
    e.target.value = "";
  };

  const handleLabSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!labQuery.trim()) return;
    setLabBusy(true);
    setLabErr(null);
    try {
      const hits = await searchResearchLab(labQuery, selectedKbId || undefined);
      setLabHits(hits);
    } catch (err) {
      setLabErr(err instanceof Error ? err.message : "Search failed.");
    } finally {
      setLabBusy(false);
    }
  };

  const handleCopy = (id: string, text: string) => {
    navigator.clipboard?.writeText(text).catch(() => undefined);
    setCopiedId(id);
    window.setTimeout(() => setCopiedId(null), 1600);
  };

  const handleHealthCheck = async () => {
    setHealthBusy(true);
    try {
      const res = await checkApiHealth(profile?.settings.functionsBaseUrl);
      await checkEngineHealth();
      setHealthResult(JSON.stringify(res, null, 2));
    } catch (err) {
      setHealthResult(
        JSON.stringify(
          { error: err instanceof Error ? err.message : "Health request failed" },
          null,
          2
        )
      );
    } finally {
      setHealthBusy(false);
    }
  };

  const nowMs = Date.now();
  const availableDocumentCount = getAvailableDocumentCount(documents);
  const bundledDocumentNames = getBundledDocumentNames(documents);
  const filteredDocuments = documents.filter((d) => {
    const matchesType = docTypeFilter === "ALL" || d.fileType === docTypeFilter;
    const q = docSearch.trim().toLowerCase();
    const matchesSearch =
      !q || d.name.toLowerCase().includes(q) || d.preview.toLowerCase().includes(q);
    let matchesDate = true;
    if (docDateFilter !== "ALL") {
      const createdMs = Date.parse(d.createdAt);
      if (!Number.isNaN(createdMs)) {
        const diffDays = (nowMs - createdMs) / (1000 * 60 * 60 * 24);
        if (docDateFilter === "TODAY") matchesDate = diffDays <= 1;
        else if (docDateFilter === "7D") matchesDate = diffDays <= 7;
        else if (docDateFilter === "30D") matchesDate = diffDays <= 30;
      }
    }
    return matchesType && matchesSearch && matchesDate;
  });
  const totalDocPages = Math.max(1, Math.ceil(filteredDocuments.length / DOCS_PER_PAGE));
  const safeDocPage = Math.min(docPage, totalDocPages);
  const paginatedDocuments = filteredDocuments.slice(
    (safeDocPage - 1) * DOCS_PER_PAGE,
    safeDocPage * DOCS_PER_PAGE
  );

  const previewDoc = previewDocId ? documents.find((d) => d.id === previewDocId) ?? null : null;
  const previewDocChunks = previewDoc
    ? chunks.filter((c) => c.documentId === previewDoc.id).sort((a, b) => a.chunkIndex - b.chunkIndex)
    : [];

  const filteredCitations = citations.filter((c) => {
    const q = citSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      c.documentName.toLowerCase().includes(q) ||
      c.question.toLowerCase().includes(q) ||
      c.snippet.toLowerCase().includes(q)
    );
  });

  const avgGrounded =
    queryLogs.length > 0
      ? Math.round(queryLogs.reduce((acc, q) => acc + q.groundedScore, 0) / queryLogs.length)
      : 0;
  const avgLatency =
    queryLogs.length > 0
      ? Math.round(queryLogs.reduce((acc, q) => acc + q.latencyMs, 0) / queryLogs.length)
      : 0;
  const vectorDimensions = chunks.find((c) => c.embedding && c.embedding.length > 0)?.embedding.length ?? 0;

  const displayedChunks = chunkFilterDocId
    ? chunks.filter((c) => c.documentId === chunkFilterDocId)
    : chunks;

  return (
    <div
      className="fixed inset-0 z-[110] flex items-center justify-center bg-black/82 p-2 backdrop-blur-md sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-label={featureMeta.title}
    >
      <div className="flex h-[92vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-[#262834] bg-[#07080d] shadow-[0_30px_90px_rgba(0,0,0,0.9)]">
        {/* Top Modal Header */}
        <div className="flex items-center justify-between gap-3 border-b border-[#222229] bg-[#0a0b10] px-5 py-3.5">
          <div className="flex min-w-0 items-center gap-3">
            <span className="text-xl">{featureMeta.icon}</span>
            <div className="min-w-0">
              <h2 className="truncate text-lg font-bold text-white">{featureMeta.title}</h2>
              <p className="truncate text-xs text-[#8b94a0]">{featureMeta.shortDesc}</p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-[#222229] bg-[#121217] p-2 text-[#8b94a0] transition hover:border-[#38e0ff] hover:text-white"
            aria-label="Close workspace modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body with Sidebar Navigation + Active Module Pane */}
        <div className="flex min-h-0 flex-1 flex-col md:flex-row">
          {/* Sidebar */}
          <aside className="flex gap-1.5 overflow-x-auto border-b border-[#222229] bg-[#06070b] p-2.5 md:w-56 md:flex-col md:overflow-y-auto md:border-r md:border-b-0">
            {NEXUS_FEATURES.map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => onSelectFeature(f.id)}
                className={`flex shrink-0 items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium transition ${
                  activeFeature === f.id
                    ? "border border-[#38e0ff]/50 bg-[#0c232d] text-white"
                    : "border border-transparent text-[#8b94a0] hover:bg-[#11131a] hover:text-white"
                }`}
              >
                <span>{f.icon}</span>
                <span className="truncate">{f.title}</span>
              </button>
            ))}
          </aside>

          {/* Content Panel */}
          <main className="min-h-0 flex-1 overflow-y-auto p-3.5 sm:p-5">
            {/* 1. AI CHAT */}
            {activeFeature === "chat" && (
              <div className="grid h-full min-h-[520px] gap-4 lg:grid-cols-[230px_1fr]">
                <div className="flex flex-col rounded-xl border border-[#222229] bg-[#050609] p-3">
                  <button
                    type="button"
                    onClick={() => void startNewConversation().catch((e) => showToast(e.message))}
                    className="nx-go mb-3 flex w-full items-center justify-center gap-1.5 py-2 text-xs"
                  >
                    <Plus className="h-3.5 w-3.5" /> New Thread
                  </button>

                  {knowledgeBases.length > 0 && (
                    <select
                      value={selectedKbId}
                      onChange={(e) => setSelectedKbId(e.target.value)}
                      className="nx-input mb-2 w-full py-1.5 text-xs"
                    >
                      <option value="">All Knowledge Bases</option>
                      {knowledgeBases.map((kb) => (
                        <option key={kb.id} value={kb.id}>
                          KB: {kb.name}
                        </option>
                      ))}
                    </select>
                  )}

                  {collections.length > 0 && (
                    <select
                      value={selectedColId}
                      onChange={(e) => setSelectedColId(e.target.value)}
                      className="nx-input mb-3 w-full py-1.5 text-xs"
                    >
                      <option value="">All Collections</option>
                      {collections.map((col) => (
                        <option key={col.id} value={col.id}>
                          Col: {col.name} ({col.documentIds.length})
                        </option>
                      ))}
                    </select>
                  )}

                  <div className="max-h-36 flex-1 space-y-1.5 overflow-y-auto lg:max-h-none">
                    {conversations.length === 0 ? (
                      <p className="p-2 text-xs text-[#8b94a0]">No saved conversations yet.</p>
                    ) : (
                      conversations.map((c) => (
                        <div
                          key={c.id}
                          className={`group flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs transition ${
                            activeConversationId === c.id
                              ? "bg-[#122630] text-[#38e0ff]"
                              : "text-[#9aa3ae] hover:bg-[#101219] hover:text-white"
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => void selectConversation(c.id)}
                            className="min-w-0 flex-1 truncate text-left"
                          >
                            {c.title}
                          </button>
                          <button
                            type="button"
                            onClick={() => void deleteConversation(c.id)}
                            className="rounded p-1 text-[#6d7682] opacity-70 hover:text-[#ff5d73] hover:opacity-100"
                            title="Delete thread"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                </div>

                <div className="flex flex-col rounded-xl border border-[#222229] bg-[#050609] p-4">
                  <div
                    ref={chatScrollRef}
                    className="flex-1 space-y-4 overflow-y-auto pr-1"
                    style={{ maxHeight: 420 }}
                  >
                    {messages.length === 0 && !isStreaming ? (
                      <div className="flex h-full flex-col items-center justify-center py-12 text-center text-sm text-[#8b94a0]">
                        <p className="font-medium text-white">Grounded Document Chat</p>
                        <p className="mt-1 max-w-md text-xs">
                          `Ask questions across ${availableDocumentCount} available documents, including ${bundledDocumentNames.length} shared PDFs and ${documents.length} uploads (${chunks.length} uploaded chunks). Answers cite supporting passages and show PDF pages when available — press Enter to send, Shift+Enter for a new line.`
                        </p>
                        {availableDocumentCount === 0 && (
                          <button
                            type="button"
                            onClick={() => onSelectFeature("docs")}
                            className="nx-go mt-4 inline-flex items-center gap-1.5 px-4 py-2 text-xs"
                          >
                            <Upload className="h-3.5 w-3.5" /> Go to Documents
                          </button>
                        )}
                      </div>
                    ) : (
                      messages.map((m, messageIndex) => {
                        const activeCiteForMsg =
                          activeMsgCite?.msgId === m.id ? activeMsgCite.citeNum : null;
                        const activeSource =
                          activeCiteForMsg !== null
                            ? m.sources.find((s) => s.citationNumber === activeCiteForMsg) ?? null
                            : null;
                        return (
                          <div
                            key={m.id}
                            className={`rounded-xl p-3.5 ${
                              m.role === "user"
                                ? "ml-auto max-w-[85%] border border-[#38e0ff]/35 bg-[#0a222d] text-white"
                                : "border border-[#222229] bg-[#0b0d13] text-[#dbe2ea]"
                            }`}
                          >
                            <div className="mb-1 flex items-center justify-between text-[11px] text-[#8b94a0]">
                              <span className="font-semibold uppercase">
                                {m.role === "user" ? "You" : "NEXUS AI"}
                              </span>
                              {m.role === "assistant" && (
                                <div className="flex items-center gap-2">
                                  <span
                                    className={`tabular-nums ${
                                      m.groundedScore > 0 ? "text-[#34d399]" : "text-[#8b94a0]"
                                    }`}
                                  >
                                    {m.groundedScore}% grounded · {m.latencyMs} ms
                                  </span>
                                  {messageIndex > 0 && messages[messageIndex - 1]?.role === "user" && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        void regenerateResponse(messages[messageIndex - 1].content)
                                      }
                                      disabled={chatBusy || isStreaming}
                                      className="inline-flex items-center gap-1 rounded border border-[#222229] px-1.5 py-0.5 text-[10px] text-[#9cb0bc] transition hover:border-[#38e0ff]/60 hover:text-white disabled:opacity-50"
                                      title="Ask the same question again"
                                    >
                                      <RefreshCw className="h-3 w-3" />
                                      Again
                                    </button>
                                  )}
                                </div>
                              )}
                            </div>
                            {m.role === "user" ? (
                              <p className="whitespace-pre-wrap text-sm">{m.content}</p>
                            ) : (
                              <>
                                <CitedMarkdown
                                  content={m.content}
                                  activeCitation={activeCiteForMsg}
                                  onSelectCitation={(n) =>
                                    setActiveMsgCite(
                                      activeCiteForMsg === n ? null : { msgId: m.id, citeNum: n }
                                    )
                                  }
                                />
                                {m.sources.length > 0 && (
                                  <div className="mt-3 flex flex-wrap gap-1.5 border-t border-[#1e202a] pt-2.5">
                                    {m.sources.map((s) => {
                                      const isSelected = activeCiteForMsg === s.citationNumber;
                                      return (
                                        <button
                                          key={`${m.id}-${s.citationNumber}`}
                                          type="button"
                                          onClick={() =>
                                            setActiveMsgCite(
                                              isSelected
                                                ? null
                                                : { msgId: m.id, citeNum: s.citationNumber }
                                            )
                                          }
                                          className={`rounded-md border px-2 py-0.5 text-[11px] transition ${
                                            isSelected
                                              ? "border-[#38e0ff] bg-[#38e0ff]/20 text-white"
                                              : "border-[#222229] bg-[#050609] text-[#9fb2c2] hover:border-[#38e0ff]/60"
                                          }`}
                                          title="Click to inspect supporting passage"
                                        >
                                          <b className="text-[#38e0ff]">[{s.citationNumber}]</b>{" "}
                                          {s.documentName}
                                          {hasSourcePage(s.documentName, s.pageNumber)
                                            ? ` · p.${s.pageNumber}`
                                            : ""} (
                                          {Math.round(s.score * 100)}%)
                                        </button>
                                      );
                                    })}
                                  </div>
                                )}
                                {activeSource && (
                                  <div className="mt-2.5 rounded-lg border border-[#38e0ff]/40 bg-[#071820] p-3 text-xs text-[#d6e4ec]">
                                    <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                                      <span className="font-semibold text-[#38e0ff]">
                                        [{activeSource.citationNumber}] {activeSource.documentName}
                                        {hasSourcePage(activeSource.documentName, activeSource.pageNumber)
                                          ? ` · Page ${activeSource.pageNumber}`
                                          : ""}
                                      </span>
                                      <div className="flex items-center gap-1.5">
                                        <button
                                          type="button"
                                          onClick={() =>
                                            handleCopy(
                                              `${m.id}-${activeSource.citationNumber}`,
                                              `"${activeSource.snippet}" — ${activeSource.documentName}${
                                                hasSourcePage(activeSource.documentName, activeSource.pageNumber)
                                                  ? `, p.${activeSource.pageNumber}`
                                                  : ""
                                              }`
                                            )
                                          }
                                          className="inline-flex items-center gap-1 rounded border border-[#222229] bg-[#0a0b10] px-2 py-0.5 text-[11px] text-[#cfd7e0] hover:border-[#38e0ff]"
                                        >
                                          {copiedId === `${m.id}-${activeSource.citationNumber}` ? (
                                            <Check className="h-3 w-3 text-[#34d399]" />
                                          ) : (
                                            <Copy className="h-3 w-3" />
                                          )}
                                          {copiedId === `${m.id}-${activeSource.citationNumber}`
                                            ? "Copied"
                                            : "Copy citation"}
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() =>
                                            openDocumentPreview(
                                              activeSource.documentId || activeSource.documentName
                                            )
                                          }
                                          className="inline-flex items-center gap-1 rounded border border-[#222229] bg-[#0a0b10] px-2 py-0.5 text-[11px] text-[#38e0ff] hover:border-[#38e0ff]"
                                        >
                                          <Eye className="h-3 w-3" /> Open doc
                                        </button>
                                      </div>
                                    </div>
                                    <p className="leading-relaxed whitespace-pre-wrap">
                                      {activeSource.snippet}
                                    </p>
                                  </div>
                                )}
                              </>
                            )}
                          </div>
                        );
                      })
                    )}

                    {/* Live streaming question & progressive AI token output */}
                    {isStreaming && (
                      <>
                        {streamingQuestion && (
                          <div className="ml-auto max-w-[85%] rounded-xl border border-[#38e0ff]/35 bg-[#0a222d] p-3.5 text-white">
                            <div className="mb-1 flex items-center justify-between text-[11px] text-[#8b94a0]">
                              <span className="font-semibold uppercase">You</span>
                            </div>
                            <p className="whitespace-pre-wrap text-sm">{streamingQuestion}</p>
                          </div>
                        )}
                        <div className="rounded-xl border border-[#38e0ff]/35 bg-[#0b0d13] p-3.5 text-[#dbe2ea]">
                          <div className="mb-1.5 flex items-center justify-between text-[11px] text-[#8b94a0]">
                            <span className="font-semibold text-[#38e0ff] uppercase">
                              NEXUS AI · Streaming
                            </span>
                            <span className="inline-flex items-center gap-1.5 text-[#38e0ff]">
                              <Loader2 className="h-3 w-3 animate-spin" />
                              {streamingText ? "Generating..." : "Retrieving passages..."}
                            </span>
                          </div>
                          {streamingText ? (
                            <div>
                              <CitedMarkdown content={streamingText} />
                              <span
                                className="ml-1 inline-block h-3.5 w-1.5 animate-pulse bg-[#38e0ff] align-middle"
                                aria-hidden="true"
                              />
                            </div>
                          ) : (
                            <p className="text-xs text-[#9cb0bc]">
                              Embedding query, searching indexed vectors, and reranking evidence...
                            </p>
                          )}
                        </div>
                      </>
                    )}
                  </div>

                  {chatError && (
                    <div className="mt-3 flex items-center gap-2 rounded-lg border border-[#ff5d73]/40 bg-[#ff5d73]/10 p-2.5 text-xs text-[#ffb3be]">
                      <AlertCircle className="h-4 w-4 shrink-0 text-[#ff5d73]" />
                      <span>{chatError}</span>
                    </div>
                  )}

                  <form onSubmit={handleChatSend} className="mt-3 flex items-end gap-2">
                    <textarea
                      rows={2}
                      value={chatInput}
                      onChange={(e) => setChatInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && !e.shiftKey) {
                          e.preventDefault();
                          void submitChatMessage();
                        }
                      }}
                      placeholder="Ask NEXUS anything... (Enter to send, Shift+Enter for new line)"
                      className="nx-input flex-1 resize-none text-sm leading-snug"
                      disabled={chatBusy || isStreaming}
                    />
                    {chatBusy || isStreaming ? (
                      <button
                        type="button"
                        onClick={cancelActiveQuery}
                        className="nx-chip inline-flex h-[46px] items-center gap-1.5 border-[#ff5d73]/50 bg-[#ff5d73]/15 px-4 text-sm font-semibold text-[#ffb3be] hover:border-[#ff5d73] hover:text-white"
                        title="Stop generating answer"
                      >
                        <Square className="h-3.5 w-3.5 fill-current" />
                        Stop
                      </button>
                    ) : (
                      <button
                        type="submit"
                        disabled={!chatInput.trim()}
                        className="nx-go inline-flex h-[46px] items-center gap-1.5 text-sm"
                      >
                        <Send className="h-4 w-4" />
                        Send
                      </button>
                    )}
                  </form>

                  {isDeveloperDebugAvailable && <RagDebugPanel trace={lastDebugTrace} />}
                </div>
              </div>
            )}

            {/* 2. DOCUMENTS */}
            {activeFeature === "docs" && (
              <div className="space-y-5">
                <section className="space-y-3 rounded-xl border border-[#222229] bg-[#050609] p-4">
                  <div>
                    <h3 className="text-sm font-bold text-white">
                      Featured PDFs ({BUNDLED_PDF_FILES.length})
                    </h3>
                    <p className="mt-1 text-xs text-[#9cb0bc]">
                      {availableDocumentCount} total documents available · shared PDFs are included
                      in answers and Study Assistant
                    </p>
                  </div>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {BUNDLED_PDF_FILES.map((fileName) => {
                      const href = `/documents/${fileName}`;
                      return (
                        <div
                          key={fileName}
                          className="flex flex-col justify-between gap-3 rounded-lg border border-[#222229] p-3 sm:flex-row sm:items-center"
                        >
                          <span className="break-all text-xs text-[#dbe2ea]">{fileName}</span>
                          <div className="flex shrink-0 gap-2">
                            <a
                              href={href}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="nx-chip text-xs"
                              aria-label={`View ${fileName}`}
                            >
                              View
                            </a>
                            <a
                              href={href}
                              download={fileName}
                              className="nx-go text-xs"
                              aria-label={`Download ${fileName}`}
                            >
                              Download
                            </a>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>

                {/* Drag-and-Drop + Button Upload Zone */}
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragActive(true);
                  }}
                  onDragLeave={() => setDragActive(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragActive(false);
                    if (e.dataTransfer.files?.length) {
                      void handleFilesSelected(e.dataTransfer.files);
                    }
                  }}
                  className={`rounded-2xl border border-dashed p-6 text-center transition ${
                    dragActive
                      ? "border-[#38e0ff] bg-[#0a2734] shadow-[0_0_25px_rgba(56,224,255,0.2)]"
                      : "border-[#38e0ff]/45 bg-[#07161e]"
                  }`}
                >
                  <input
                    ref={fileRef}
                    type="file"
                    multiple
                    accept=".pdf,.docx,.txt,.md,.markdown,.csv"
                    onChange={handleFileUpload}
                    className="hidden"
                  />
                  <Upload className="mx-auto mb-2 h-7 w-7 text-[#38e0ff]" />
                  <h3 className="text-base font-bold text-white">
                    {dragActive
                      ? "Drop files here to extract & embed"
                      : "Drag & Drop or Upload PDF, DOCX, TXT, Markdown, or CSV"}
                  </h3>
                  <p className="mx-auto mt-1 max-w-xl text-xs text-[#9cb0bc]">
                    Supported formats: <strong>PDF (up to 25 MiB), DOCX, TXT, MD, CSV (up to 3 MiB)</strong>.
                    Searchable PDFs are extracted in your browser; scanned PDFs use OCR and must be 3 MiB or smaller.
                    Files are validated, chunked (
                    {profile?.settings.chunkSize ?? 800} chars), embedded with{" "}
                    <code className="text-[#38e0ff]">gemini-embedding-001</code>, and indexed for
                    vector retrieval.
                  </p>

                  <div className="mt-4 flex flex-wrap items-center justify-center gap-3">
                    {knowledgeBases.length > 0 && (
                      <select
                        value={selectedKbId}
                        onChange={(e) => setSelectedKbId(e.target.value)}
                        className="nx-input py-2 text-xs"
                      >
                        <option value="">Default Knowledge Base</option>
                        {knowledgeBases.map((kb) => (
                          <option key={kb.id} value={kb.id}>
                            Assign to: {kb.name}
                          </option>
                        ))}
                      </select>
                    )}
                    <button
                      type="button"
                      disabled={uploadBusy}
                      onClick={() => fileRef.current?.click()}
                      className="nx-go inline-flex items-center gap-2 text-xs"
                    >
                      {uploadBusy ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Upload className="h-4 w-4" />
                      )}
                      {uploadBusy ? "Extracting & Embedding..." : "Upload Documents"}
                    </button>
                  </div>

                  {uploadErr && (
                    <div className="mx-auto mt-3 max-w-xl rounded-lg border border-[#ff5d73]/40 bg-[#ff5d73]/10 p-2.5 text-xs text-[#ffb3be]">
                      {uploadErr}
                    </div>
                  )}
                </div>

                {/* Real Upload Progress & Processing Queue */}
                {uploadTasks.length > 0 && (
                  <div className="rounded-xl border border-[#222229] bg-[#0a0b10] p-4">
                    <div className="mb-2.5 flex items-center justify-between">
                      <h4 className="text-xs font-bold tracking-wider text-[#38e0ff] uppercase">
                        Upload &amp; Indexing Progress ({uploadTasks.length})
                      </h4>
                      <button
                        type="button"
                        onClick={clearUploadTasks}
                        className="text-xs text-[#8b94a0] hover:text-white"
                      >
                        Clear finished
                      </button>
                    </div>
                    <div className="space-y-2">
                      {uploadTasks.map((task) => (
                        <div
                          key={task.id}
                          className="rounded-lg border border-[#1d202b] bg-[#050609] p-2.5 text-xs"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="truncate font-medium text-white">
                              {task.fileName}{" "}
                              <span className="text-[#8b94a0]">
                                ({formatBytes(task.fileSize)})
                              </span>
                            </span>
                            <div className="flex items-center gap-2">
                              <span
                                className={
                                  task.stage === "done"
                                    ? "text-[#34d399]"
                                    : task.stage === "error"
                                    ? "text-[#ff5d73]"
                                    : "text-[#38e0ff]"
                                }
                              >
                                {task.stage === "done"
                                  ? "Completed"
                                  : task.stage === "error"
                                  ? "Failed"
                                  : `${task.stage} · ${task.progress}%`}
                              </span>
                              {task.stage === "error" && task.file && (
                                <button
                                  type="button"
                                  onClick={() => void retryUploadTask(task.id)}
                                  className="inline-flex items-center gap-1 rounded border border-[#38e0ff]/40 bg-[#38e0ff]/10 px-2 py-0.5 text-[11px] text-[#38e0ff] hover:bg-[#38e0ff]/20"
                                >
                                  <RotateCcw className="h-3 w-3" /> Retry
                                </button>
                              )}
                            </div>
                          </div>
                          <div className="mt-1 text-[11px] text-[#9cb0bc]">
                            {task.error || task.message}
                          </div>
                          {task.stage !== "error" && (
                            <div className="nx-bar mt-1.5">
                              <i style={{ width: `${task.progress}%` }} />
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Document Preview Panel */}
                {previewDoc && (
                  <div className="rounded-xl border border-[#38e0ff]/45 bg-[#061219] p-4">
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-[#1c2b35] pb-2.5">
                      <div className="flex items-center gap-2 min-w-0">
                        <FileText className="h-4 w-4 shrink-0 text-[#38e0ff]" />
                        <h4 className="truncate text-sm font-bold text-white">
                          Preview: {previewDoc.name}
                        </h4>
                        <span className="rounded bg-[#38e0ff]/15 px-2 py-0.5 text-[10px] font-bold text-[#38e0ff]">
                          {previewDocChunks.length} chunks ·{" "}
                          {previewDocChunks[0]?.embedding.length ?? 0}-d vectors
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleDownloadExtractedText(previewDoc)}
                          className="nx-chip inline-flex items-center gap-1 text-xs"
                        >
                          <Download className="h-3.5 w-3.5" /> Download Text
                        </button>
                        <button
                          type="button"
                          onClick={() => setPreviewDocId(null)}
                          className="nx-chip text-xs"
                        >
                          Close Preview
                        </button>
                      </div>
                    </div>
                    <pre className="max-h-72 overflow-y-auto rounded-lg border border-[#1a222b] bg-[#040609] p-3 font-mono text-xs leading-relaxed whitespace-pre-wrap text-[#dbe2ea]">
                      {getDocumentFullText(previewDoc.id) || previewDoc.preview}
                    </pre>
                  </div>
                )}

                {/* Search, File-Type & Date Filter Bar */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="relative min-w-[200px] flex-1">
                    <Search className="pointer-events-none absolute top-2.5 left-3 h-3.5 w-3.5 text-[#8b94a0]" />
                    <input
                      type="text"
                      value={docSearch}
                      onChange={(e) => setDocSearch(e.target.value)}
                      placeholder="Search documents by filename or extracted content..."
                      className="nx-input w-full py-2 pl-8 text-xs"
                    />
                  </div>
                  <select
                    value={docDateFilter}
                    onChange={(e) =>
                      setDocDateFilter(e.target.value as "ALL" | "TODAY" | "7D" | "30D")
                    }
                    className="nx-input py-2 text-xs"
                    aria-label="Filter documents by date"
                  >
                    <option value="ALL">All dates</option>
                    <option value="TODAY">Last 24 hours</option>
                    <option value="7D">Last 7 days</option>
                    <option value="30D">Last 30 days</option>
                  </select>
                  <div className="flex flex-wrap gap-1.5">
                    {["ALL", "PDF", "DOCX", "TXT", "MD", "CSV"].map((t) => (
                      <button
                        key={t}
                        type="button"
                        onClick={() => setDocTypeFilter(t)}
                        className={`nx-chip px-2.5 py-1 text-[11px] ${
                          docTypeFilter === t ? "on" : ""
                        }`}
                      >
                        {t}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-2.5">
                  <div className="flex items-center justify-between text-xs text-[#8b94a0]">
                    <span>
                      Showing {filteredDocuments.length} of {documents.length} uploaded document(s)
                      {" · "}{bundledDocumentNames.length} shared PDF(s) available
                    </span>
                    <span className="tabular-nums">
                      {chunks.length} total embedded chunks
                      {vectorDimensions > 0 ? ` · ${vectorDimensions}-d vectors` : ""}
                    </span>
                  </div>

                  {filteredDocuments.length === 0 ? (
                    <div className="rounded-xl border border-[#222229] bg-[#050609] p-6 text-center text-xs text-[#8b94a0]">
                      {documents.length === 0
                        ? `No uploaded documents yet. The ${BUNDLED_PDF_FILES.length} shared PDFs above are ready to search and study; upload more files here.`
                        : "No documents match your current search or filter."}
                    </div>
                  ) : (
                    <>
                      {paginatedDocuments.map((d) => {
                        const isRenaming = renamingId === d.id;
                        const createdStr = new Date(d.createdAt).toLocaleDateString();
                        const statusLabel =
                          d.status === "indexed"
                            ? "Indexed"
                            : d.status === "processing"
                            ? "Processing"
                            : "Failed";
                        const statusCls =
                          d.status === "indexed"
                            ? "border-[#34d399]/35 bg-[#34d399]/10 text-[#34d399]"
                            : d.status === "processing"
                            ? "border-[#38e0ff]/35 bg-[#38e0ff]/10 text-[#38e0ff]"
                            : "border-[#ff5d73]/35 bg-[#ff5d73]/10 text-[#ff5d73]";
                        return (
                          <div
                            key={d.id}
                            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#222229] bg-[#0a0b10] p-4"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="rounded bg-[#38e0ff]/15 px-2 py-0.5 text-[10px] font-bold text-[#38e0ff]">
                                  {d.fileType}
                                </span>
                                <span
                                  className={`rounded border px-1.5 py-0.5 text-[10px] font-medium ${statusCls}`}
                                >
                                  {statusLabel}
                                </span>
                                {isRenaming ? (
                                  <form
                                    onSubmit={async (e) => {
                                      e.preventDefault();
                                      try {
                                        await renameDocument(d, renameValue);
                                        setRenamingId(null);
                                      } catch (err) {
                                        showToast(
                                          err instanceof Error ? err.message : "Rename failed"
                                        );
                                      }
                                    }}
                                    className="flex flex-1 items-center gap-1.5"
                                  >
                                    <input
                                      type="text"
                                      value={renameValue}
                                      onChange={(e) => setRenameValue(e.target.value)}
                                      className="nx-input flex-1 py-1 text-xs"
                                      autoFocus
                                    />
                                    <button type="submit" className="nx-go px-2.5 py-1 text-[11px]">
                                      Save
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setRenamingId(null)}
                                      className="nx-chip px-2 py-1 text-[11px]"
                                    >
                                      Cancel
                                    </button>
                                  </form>
                                ) : (
                                  <span className="truncate font-semibold text-white">{d.name}</span>
                                )}
                              </div>
                              <p className="mt-1 line-clamp-2 text-xs text-[#8b94a0]">{d.preview}</p>
                              <div className="mt-1.5 text-[11px] text-[#6d7682] tabular-nums">
                                {d.chunkCount} chunks · {formatBytes(d.sizeBytes)} · {createdStr} ·{" "}
                                Vector index
                              </div>
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => setPreviewDocId(d.id)}
                                className="inline-flex items-center gap-1 rounded-xl border border-[#222229] bg-[#121217] px-2.5 py-1.5 text-xs text-[#dbe2ea] transition hover:border-[#38e0ff] hover:text-[#38e0ff]"
                                title="Preview extracted document text"
                              >
                                <Eye className="h-3.5 w-3.5" /> Preview
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDownloadExtractedText(d)}
                                className="rounded-xl border border-[#222229] bg-[#121217] p-1.5 text-[#8b94a0] transition hover:border-[#38e0ff] hover:text-[#38e0ff]"
                                title="Download extracted text"
                              >
                                <Download className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setRenamingId(d.id);
                                  setRenameValue(d.name);
                                }}
                                className="rounded-xl border border-[#222229] bg-[#121217] p-1.5 text-[#8b94a0] transition hover:border-[#38e0ff] hover:text-[#38e0ff]"
                                title="Rename document"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={reindexingId === d.id}
                                onClick={async () => {
                                  setReindexingId(d.id);
                                  try {
                                    await reindexDocument(d);
                                  } catch (err) {
                                    showToast(
                                      err instanceof Error ? err.message : "Re-indexing failed"
                                    );
                                  } finally {
                                    setReindexingId(null);
                                  }
                                }}
                                className="inline-flex items-center gap-1 rounded-xl border border-[#222229] bg-[#121217] px-2.5 py-1.5 text-xs text-[#38e0ff] transition hover:border-[#38e0ff] disabled:opacity-50"
                                title="Re-chunk and re-embed document vectors"
                              >
                                <RefreshCw
                                  className={`h-3.5 w-3.5 ${
                                    reindexingId === d.id ? "animate-spin" : ""
                                  }`}
                                />
                                <span>{reindexingId === d.id ? "Re-indexing..." : "Re-index"}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  if (previewDocId === d.id) setPreviewDocId(null);
                                  void removeDocument(d);
                                }}
                                className="rounded-xl border border-[#222229] bg-[#121217] p-1.5 text-[#8b94a0] transition hover:border-[#ff5d73] hover:text-[#ff5d73]"
                                title="Delete document and chunks"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                        );
                      })}

                      {totalDocPages > 1 && (
                        <div className="flex items-center justify-between pt-2 text-xs text-[#8b94a0]">
                          <span className="tabular-nums">
                            Page {safeDocPage} of {totalDocPages} ({filteredDocuments.length}{" "}
                            documents)
                          </span>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              disabled={safeDocPage <= 1}
                              onClick={() => setDocPage((p) => Math.max(1, p - 1))}
                              className="nx-chip inline-flex items-center gap-1 text-xs disabled:opacity-40"
                            >
                              <ChevronLeft className="h-3.5 w-3.5" /> Prev
                            </button>
                            <button
                              type="button"
                              disabled={safeDocPage >= totalDocPages}
                              onClick={() => setDocPage((p) => Math.min(totalDocPages, p + 1))}
                              className="nx-chip inline-flex items-center gap-1 text-xs disabled:opacity-40"
                            >
                              Next <ChevronRight className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </div>
              </div>
            )}

            {/* 3. KNOWLEDGE BASE */}
            {activeFeature === "kb" && (
              <div className="space-y-5">
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div className="rounded-xl border border-[#222229] bg-[#0a0b10] p-3.5">
                    <div className="text-[11px] text-[#8b94a0]">Documents Available</div>
                    <div className="num mt-1 text-xl font-bold text-white tabular-nums">
                      {availableDocumentCount}
                    </div>
                  </div>
                  <div className="rounded-xl border border-[#222229] bg-[#0a0b10] p-3.5">
                    <div className="text-[11px] text-[#8b94a0]">Total Chunks</div>
                    <div className="num mt-1 text-xl font-bold text-[#38e0ff] tabular-nums">
                      {chunks.length}
                    </div>
                  </div>
                  <div className="rounded-xl border border-[#222229] bg-[#0a0b10] p-3.5">
                    <div className="text-[11px] text-[#8b94a0]">Embedded Vectors</div>
                    <div className="num mt-1 text-xl font-bold text-[#34d399] tabular-nums">
                      {chunks.filter((c) => c.embedding && c.embedding.length > 0).length}
                    </div>
                  </div>
                  <div className="rounded-xl border border-[#222229] bg-[#0a0b10] p-3.5">
                    <div className="text-[11px] text-[#8b94a0]">Vector Dimensions</div>
                    <div className="num mt-1 text-xl font-bold text-[#ffb347] tabular-nums">
                      {vectorDimensions > 0 ? `${vectorDimensions}-d` : "—"}
                    </div>
                  </div>
                </div>

                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!kbName.trim()) return;
                    try {
                      await createKnowledgeBase(kbName, kbDesc);
                      setKbName("");
                      setKbDesc("");
                    } catch (err) {
                      showToast(err instanceof Error ? err.message : "Failed to create KB");
                    }
                  }}
                  className="grid gap-3 rounded-xl border border-[#222229] bg-[#0a0b10] p-4 sm:grid-cols-[1fr_1.4fr_auto]"
                >
                  <input
                    type="text"
                    required
                    value={kbName}
                    onChange={(e) => setKbName(e.target.value)}
                    placeholder="Knowledge base name"
                    className="nx-input text-xs"
                  />
                  <input
                    type="text"
                    value={kbDesc}
                    onChange={(e) => setKbDesc(e.target.value)}
                    placeholder="Short description (optional)"
                    className="nx-input text-xs"
                  />
                  <button type="submit" className="nx-go text-xs">
                    + Create KB
                  </button>
                </form>

                {knowledgeBases.length > 0 && (
                  <div className="grid gap-3 sm:grid-cols-2">
                    {knowledgeBases.map((kb) => {
                      const kbDocs = documents.filter((d) => d.knowledgeBaseId === kb.id);
                      const kbChunks = chunks.filter((c) => c.knowledgeBaseId === kb.id);
                      return (
                        <div
                          key={kb.id}
                          className="flex items-start justify-between rounded-xl border border-[#222229] bg-[#0a0b10] p-4"
                        >
                          <div>
                            <h4 className="font-bold text-white">{kb.name}</h4>
                            <p className="mt-1 text-xs text-[#8b94a0]">
                              {kb.description || "Isolated knowledge base"}
                            </p>
                            <div className="mt-2 text-[11px] text-[#38e0ff] tabular-nums">
                              {kbDocs.length} documents · {kbChunks.length} embedded chunks
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => void deleteKnowledgeBase(kb.id)}
                            className="rounded-lg p-1.5 text-[#8b94a0] hover:text-[#ff5d73]"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Real Chunk & Embedding Inspector */}
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="text-xs font-semibold tracking-wider text-[#8b94a0] uppercase">
                      Indexed Chunks &amp; Vector Inspector ({displayedChunks.length})
                    </h4>
                    {documents.length > 0 && (
                      <select
                        value={chunkFilterDocId}
                        onChange={(e) => setChunkFilterDocId(e.target.value)}
                        className="nx-input py-1 text-xs"
                      >
                        <option value="">All Documents</option>
                        {documents.map((d) => (
                          <option key={d.id} value={d.id}>
                            {d.name} ({d.chunkCount})
                          </option>
                        ))}
                      </select>
                    )}
                  </div>

                  {displayedChunks.length === 0 ? (
                    <div className="rounded-xl border border-[#222229] bg-[#050609] p-6 text-center text-xs text-[#8b94a0]">
                      No chunks indexed yet. Upload a document in Documents to inspect its chunks
                      and vector dimensions here.
                    </div>
                  ) : (
                    <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
                      {displayedChunks.slice(0, 40).map((c) => (
                        <div
                          key={c.id}
                          className="rounded-xl border border-[#222229] bg-[#0a0b10] p-3 text-xs"
                        >
                          <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
                            <span className="font-semibold text-[#38e0ff]">
                              {c.documentName}
                              {hasSourcePage(c.documentName, c.pageNumber)
                                ? ` · Page ${c.pageNumber}`
                                : ""}
                              {" · "}Chunk #{c.chunkIndex + 1}
                            </span>
                            <span className="tabular-nums text-[11px] text-[#34d399]">
                              ~{c.tokenEstimate} tokens · {c.embedding.length}-d vector
                            </span>
                          </div>
                          <p className="line-clamp-3 leading-relaxed text-[#cfd7e0]">{c.text}</p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* 4. RESEARCH LAB */}
            {activeFeature === "lab" && (
              <div className="space-y-4">
                <form onSubmit={handleLabSearch} className="flex flex-wrap gap-2">
                  <input
                    type="text"
                    value={labQuery}
                    onChange={(e) => setLabQuery(e.target.value)}
                    placeholder="Enter concept or phrase for semantic vector search..."
                    className="nx-input flex-1 text-sm"
                  />
                  <button
                    type="submit"
                    disabled={labBusy || !labQuery.trim()}
                    className="nx-go inline-flex items-center gap-1.5 text-sm"
                  >
                    {labBusy ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Search className="h-4 w-4" />
                    )}
                    Search Vectors
                  </button>
                </form>

                {labErr && (
                  <div className="rounded-xl border border-[#ff5d73]/40 bg-[#ff5d73]/10 p-3 text-xs text-[#ffb3be]">
                    {labErr}
                  </div>
                )}

                {labHits.length === 0 ? (
                  <div className="rounded-xl border border-[#222229] bg-[#050609] p-8 text-center text-xs text-[#8b94a0]">
                    Run a semantic query above to inspect real cosine similarity &amp; hybrid
                    lexical scores across your {chunks.length} indexed chunk(s).
                  </div>
                ) : (
                  <div className="space-y-3">
                    {labHits.map((hit) => (
                      <div
                        key={hit.chunkId}
                        className="rounded-xl border border-[#222229] bg-[#0a0b10] p-4"
                      >
                        <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                          <span className="font-semibold text-[#38e0ff]">
                            [{hit.citationNumber}] {hit.documentName}
                            {hasSourcePage(hit.documentName, hit.pageNumber)
                              ? ` · Page ${hit.pageNumber}`
                              : ""}
                          </span>
                          <div className="flex items-center gap-2 tabular-nums">
                            <span className="rounded bg-[#34d399]/15 px-2 py-0.5 text-[#34d399]">
                              Combined {Math.round(hit.combinedScore * 100)}%
                            </span>
                            <span className="rounded bg-[#8b7cff]/15 px-2 py-0.5 text-[#c0b7ff]">
                              Cosine {hit.semanticScore.toFixed(3)}
                            </span>
                            <span className="rounded bg-[#ffb347]/15 px-2 py-0.5 text-[#ffb347]">
                              Lexical {hit.lexicalScore.toFixed(3)}
                            </span>
                          </div>
                        </div>
                        <p className="text-xs leading-relaxed whitespace-pre-wrap text-[#dbe2ea]">
                          {hit.text}
                        </p>
                        <div className="mt-2.5 flex flex-wrap items-center gap-3">
                          <button
                            type="button"
                            onClick={() => {
                              setChatInput(
                                `Explain in detail from ${hit.documentName}${
                                  hasSourcePage(hit.documentName, hit.pageNumber)
                                    ? ` p.${hit.pageNumber}`
                                    : ""
                                }: ${labQuery}`
                              );
                              onSelectFeature("chat");
                            }}
                            className="text-xs text-[#38e0ff] hover:underline"
                          >
                            Ask in AI Chat →
                          </button>
                          <button
                            type="button"
                            onClick={() => openDocumentPreview(hit.documentId)}
                            className="text-xs text-[#9cb0bc] hover:text-white"
                          >
                            Preview Document
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              handleCopy(
                                hit.chunkId,
                                `"${hit.text}" — ${hit.documentName}${
                                  hasSourcePage(hit.documentName, hit.pageNumber)
                                    ? `, p.${hit.pageNumber}`
                                    : ""
                                }`
                              )
                            }
                            className="text-xs text-[#9cb0bc] hover:text-white"
                          >
                            {copiedId === hit.chunkId ? "Copied ✓" : "Copy citation"}
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* 5. STUDY ASSISTANT */}
            {activeFeature === "study" && (
              <div className="space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setStudyMode("cards")}
                      className={`nx-chip ${studyMode === "cards" ? "on" : ""}`}
                    >
                      Flashcards
                    </button>
                    <button
                      type="button"
                      onClick={() => setStudyMode("quiz")}
                      className={`nx-chip ${studyMode === "quiz" ? "on" : ""}`}
                    >
                      Interactive Quiz
                    </button>
                  </div>

                  <button
                    type="button"
                    disabled={studyBusy || availableDocumentCount === 0}
                    onClick={async () => {
                      setStudyBusy(true);
                      try {
                        await generateStudyDeck();
                        setFlippedMap({});
                        setQuizAnswers({});
                      } catch (err) {
                        showToast(err instanceof Error ? err.message : "Failed to generate deck");
                      } finally {
                        setStudyBusy(false);
                      }
                    }}
                    className="nx-go inline-flex items-center gap-1.5 text-xs disabled:opacity-40"
                  >
                    {studyBusy ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Sparkles className="h-4 w-4" />
                    )}
                    {studyBusy ? "Generating via Gemini..." : "Generate New Deck from Documents"}
                  </button>
                </div>

                {studyDecks.length === 0 ? (
                  <div className="rounded-xl border border-[#222229] bg-[#050609] p-8 text-center text-xs text-[#8b94a0]">
                    <BookOpen className="mx-auto mb-2 h-6 w-6 text-[#38e0ff]" />
                    <p>
                      No study decks yet. Generate grounded flashcards and multiple-choice
                      questions from the included PDFs or your uploaded documents.
                    </p>
                  </div>
                ) : studyMode === "cards" ? (
                  <div className="grid gap-4 sm:grid-cols-2">
                    {studyDecks[0].cards.map((card, idx) => (
                      <div
                        key={idx}
                        className={`fc ${flippedMap[idx] ? "flipped" : ""}`}
                        onClick={() => setFlippedMap((p) => ({ ...p, [idx]: !p[idx] }))}
                      >
                        <div className="fci">
                          <div className="fcf">
                            <div>
                              <div className="mb-1.5 text-[10px] tracking-widest text-[#38e0ff] uppercase">
                                Card {idx + 1} · Click to flip
                              </div>
                              <p className="text-sm font-medium text-white">{card.question}</p>
                            </div>
                          </div>
                          <div className="fcb">
                            <div>
                              <div className="mb-1.5 text-[10px] tracking-widest text-[#ffb347] uppercase">
                                {card.source}
                              </div>
                              <p className="text-xs leading-relaxed text-white">{card.answer}</p>
                            </div>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="space-y-4">
                    {studyDecks[0].cards.map((card, idx) => {
                      const options =
                        card.options && card.options.length >= 2
                          ? card.options
                          : [card.answer, "Not mentioned in the uploaded documents"];
                      const chosen = quizAnswers[idx];
                      return (
                        <div
                          key={idx}
                          className="rounded-xl border border-[#222229] bg-[#0a0b10] p-4"
                        >
                          <div className="text-xs font-semibold text-[#38e0ff]">
                            Q{idx + 1} · {card.source}
                          </div>
                          <p className="mt-1 text-sm font-semibold text-white">{card.question}</p>
                          <div className="mt-3 grid gap-2 sm:grid-cols-2">
                            {options.map((opt) => {
                              const isSelected = chosen === opt;
                              const isCorrect = opt === card.answer;
                              let cls = "border-[#222229] bg-[#050609] text-[#cfd7e0]";
                              if (chosen) {
                                if (isCorrect) {
                                  cls = "border-[#34d399] bg-[#34d399]/15 text-[#a7f3d0]";
                                } else if (isSelected) {
                                  cls = "border-[#ff5d73] bg-[#ff5d73]/15 text-[#fecdd3]";
                                }
                              }
                              return (
                                <button
                                  key={opt}
                                  type="button"
                                  onClick={() => setQuizAnswers((p) => ({ ...p, [idx]: opt }))}
                                  className={`rounded-lg border px-3 py-2 text-left text-xs transition ${cls}`}
                                >
                                  {opt}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* 6. COLLECTIONS */}
            {activeFeature === "cols" && (
              <div className="space-y-4">
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!colName.trim()) return;
                    try {
                      await createCollection(colName);
                      setColName("");
                    } catch (err) {
                      showToast(err instanceof Error ? err.message : "Could not create collection");
                    }
                  }}
                  className="flex gap-2"
                >
                  <input
                    type="text"
                    required
                    value={colName}
                    onChange={(e) => setColName(e.target.value)}
                    placeholder="New collection name (e.g. Exam Prep, Research Papers)"
                    className="nx-input flex-1 text-xs"
                  />
                  <button type="submit" className="nx-go text-xs">
                    + Add Collection
                  </button>
                </form>

                {collections.length === 0 ? (
                  <div className="rounded-xl border border-[#222229] bg-[#050609] p-6 text-center text-xs text-[#8b94a0]">
                    No collections yet. Create one above to group your uploaded documents.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {collections.map((col) => (
                      <div
                        key={col.id}
                        className="rounded-xl border border-[#222229] bg-[#0a0b10] p-4"
                      >
                        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                          <h4 className="font-bold text-white">
                            {col.name}{" "}
                            <span className="text-xs font-normal text-[#8b94a0]">
                              ({col.documentIds.length} docs)
                            </span>
                          </h4>
                          <div className="flex items-center gap-2">
                            {col.documentIds.length > 0 && (
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedColId(col.id);
                                  onSelectFeature("chat");
                                }}
                                className="nx-chip text-xs text-[#38e0ff]"
                              >
                                Chat with Collection →
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => void deleteCollection(col.id)}
                              className="text-[#8b94a0] hover:text-[#ff5d73]"
                              title="Delete collection"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </div>

                        {documents.length === 0 ? (
                          <p className="text-xs text-[#8b94a0]">
                            Upload documents to assign them to this collection.
                          </p>
                        ) : (
                          <div className="flex flex-wrap gap-2">
                            {documents.map((docItem) => {
                              const included = col.documentIds.includes(docItem.id);
                              return (
                                <button
                                  key={docItem.id}
                                  type="button"
                                  onClick={() => {
                                    const next = included
                                      ? col.documentIds.filter((id) => id !== docItem.id)
                                      : [...col.documentIds, docItem.id];
                                    void updateCollectionDocuments(col.id, next);
                                  }}
                                  className={`nx-chip text-xs ${included ? "on" : ""}`}
                                >
                                  {included ? "✓ " : "+ "}
                                  {docItem.name}
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* 7. SOURCES & CITATIONS */}
            {activeFeature === "cit" && (
              <div className="space-y-3">
                <div className="relative">
                  <Search className="pointer-events-none absolute top-2.5 left-3 h-3.5 w-3.5 text-[#8b94a0]" />
                  <input
                    type="text"
                    value={citSearch}
                    onChange={(e) => setCitSearch(e.target.value)}
                    placeholder="Search citations by document, question, or excerpt..."
                    className="nx-input w-full py-2 pl-8 text-xs"
                  />
                </div>
                {filteredCitations.length === 0 ? (
                  <div className="rounded-xl border border-[#222229] bg-[#050609] p-8 text-center text-xs text-[#8b94a0]">
                    {citations.length === 0
                      ? "No citations recorded yet. Ask a document-grounded question in AI Chat or Dashboard to verify and inspect exact source passages here."
                      : "No citations match your search."}
                  </div>
                ) : (
                  filteredCitations.map((cit) => (
                    <div
                      key={cit.id}
                      className="rounded-xl border border-[#222229] bg-[#0a0b10] p-4"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="text-xs font-semibold text-[#38e0ff]">
                          {cit.documentName}
                          {hasSourcePage(cit.documentName, cit.pageNumber)
                            ? ` · Page ${cit.pageNumber}`
                            : ""}
                          {" "}({Math.round(cit.score * 100)}%)
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openDocumentPreview(cit.documentName)}
                            className="nx-chip inline-flex items-center gap-1 text-[11px]"
                          >
                            <Eye className="h-3 w-3" /> Preview doc
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              handleCopy(
                                cit.id,
                                `"${cit.snippet}" — ${cit.documentName}${
                                  hasSourcePage(cit.documentName, cit.pageNumber)
                                    ? `, p.${cit.pageNumber}`
                                    : ""
                                }`
                              )
                            }
                            className="nx-chip inline-flex items-center gap-1 text-[11px]"
                          >
                            {copiedId === cit.id ? (
                              <Check className="h-3 w-3 text-[#34d399]" />
                            ) : (
                              <Copy className="h-3 w-3" />
                            )}
                            {copiedId === cit.id ? "Copied" : "Copy citation"}
                          </button>
                        </div>
                      </div>
                      <div className="mt-1 text-xs text-[#8b94a0]">Query: {cit.question}</div>
                      <p className="mt-2 rounded-lg bg-[#050609] p-3 text-xs leading-relaxed text-[#dbe2ea]">
                        {cit.snippet}
                      </p>
                    </div>
                  ))
                )}
              </div>
            )}

            {/* 8. ANALYTICS */}
            {activeFeature === "an" && (
              <div className="space-y-5">
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div className="rounded-xl border border-[#222229] bg-[#0a0b10] p-4">
                    <div className="text-xs text-[#8b94a0]">Total Queries</div>
                    <div className="num mt-1 text-2xl font-bold text-[#38e0ff] tabular-nums">
                      {queryLogs.length}
                    </div>
                  </div>
                  <div className="rounded-xl border border-[#222229] bg-[#0a0b10] p-4">
                    <div className="text-xs text-[#8b94a0]">Avg Grounded</div>
                    <div className="num mt-1 text-2xl font-bold text-[#34d399] tabular-nums">
                      {queryLogs.length > 0 ? `${avgGrounded}%` : "—"}
                    </div>
                  </div>
                  <div className="rounded-xl border border-[#222229] bg-[#0a0b10] p-4">
                    <div className="text-xs text-[#8b94a0]">Avg Latency</div>
                    <div className="num mt-1 text-2xl font-bold text-[#ffb347] tabular-nums">
                      {queryLogs.length > 0 ? `${avgLatency} ms` : "—"}
                    </div>
                  </div>
                  <div className="rounded-xl border border-[#222229] bg-[#0a0b10] p-4">
                    <div className="text-xs text-[#8b94a0]">Indexed Chunks</div>
                    <div className="num mt-1 text-2xl font-bold text-[#8b7cff] tabular-nums">
                      {chunks.length}
                    </div>
                  </div>
                </div>

                <div>
                  <h4 className="mb-2 text-xs font-semibold tracking-wider text-[#8b94a0] uppercase">
                    Recent Query History
                  </h4>
                  {queryLogs.length === 0 ? (
                    <div className="rounded-xl border border-[#222229] bg-[#050609] p-6 text-center text-xs text-[#8b94a0]">
                      No query telemetry yet. Ask a question to record real groundedness and
                      response latency.
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {queryLogs.map((log) => (
                        <div
                          key={log.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#222229] bg-[#0a0b10] px-4 py-3 text-xs"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="truncate font-medium text-white">{log.question}</div>
                            <div className="mt-0.5 text-[11px] text-[#8b94a0]">
                              {log.sourceLabels.join(" · ") || "No supporting sources found"}
                            </div>
                          </div>
                          <div className="flex items-center gap-3 tabular-nums">
                            <span
                              className={
                                log.groundedScore > 0 ? "text-[#34d399]" : "text-[#8b94a0]"
                              }
                            >
                              {log.groundedScore}%
                            </span>
                            <span className="text-[#ffb347]">{log.latencyMs} ms</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* 9. INTEGRATIONS (Honest status — no fake connected toggles) */}
            {activeFeature === "integ" && (
              <div className="space-y-4">
                <div className="rounded-xl border border-[#ffb347]/35 bg-[#ffb347]/10 p-3.5 text-xs text-[#ffd79e]">
                  External OAuth connectors (Google Drive, Notion, Slack, GitHub) are{" "}
                  <strong>not implemented yet</strong> and are clearly marked as unavailable so no
                  fake connections are shown. Upload your PDF, DOCX, TXT, MD, or CSV files directly
                  in the <strong>Documents</strong> panel right now.
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  {INTEGRATIONS_LIST.map((item) => (
                    <div
                      key={item.name}
                      className="rounded-xl border border-[#222229] bg-[#0a0b10] p-4 opacity-85"
                    >
                      <div className="mb-2 flex items-center justify-between">
                        <h4 className="font-bold text-white">{item.name}</h4>
                        <span className="rounded-full border border-[#222229] bg-[#14161e] px-2.5 py-0.5 text-[11px] text-[#8b94a0]">
                          Coming soon
                        </span>
                      </div>
                      <p className="text-xs text-[#8b94a0]">{item.desc}</p>
                      <div className="mt-3 text-[11px] text-[#6d7682]">
                        Status: Not connected (OAuth app credentials required)
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* 10. TEAM WORKSPACE */}
            {activeFeature === "team" && (
              <div className="space-y-4">
                <div className="rounded-xl border border-[#222229] bg-[#0a0b10] p-3 text-xs text-[#9cb0bc]">
                  Manage collaborator records and workspace roles. Automated email invitations require an external email/SMTP provider and are not dispatched automatically.
                </div>
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!memberEmail.trim()) return;
                    try {
                      await inviteTeamMember(memberName, memberEmail, memberRole);
                      setMemberName("");
                      setMemberEmail("");
                    } catch (err) {
                      showToast(err instanceof Error ? err.message : "Could not add member");
                    }
                  }}
                  className="grid gap-2 rounded-xl border border-[#222229] bg-[#0a0b10] p-4 sm:grid-cols-[1fr_1.3fr_auto_auto]"
                >
                  <input
                    type="text"
                    required
                    value={memberName}
                    onChange={(e) => setMemberName(e.target.value)}
                    placeholder="Member name"
                    className="nx-input text-xs"
                  />
                  <input
                    type="email"
                    required
                    value={memberEmail}
                    onChange={(e) => setMemberEmail(e.target.value)}
                    placeholder="colleague@company.com"
                    className="nx-input text-xs"
                  />
                  <select
                    value={memberRole}
                    onChange={(e) => setMemberRole(e.target.value as TeamMember["role"])}
                    className="nx-input text-xs"
                  >
                    <option value="Editor">Editor</option>
                    <option value="Viewer">Viewer</option>
                    <option value="Invited">Invited</option>
                  </select>
                  <button type="submit" className="nx-go text-xs">
                    Add Member
                  </button>
                </form>

                <div className="space-y-2">
                  {teamMembers.length === 0 ? (
                    <div className="rounded-xl border border-[#222229] bg-[#050609] p-6 text-center text-xs text-[#8b94a0]">
                      No team members added yet. Add collaborators above to manage workspace roles.
                    </div>
                  ) : (
                    teamMembers.map((m) => (
                      <div
                        key={m.id}
                        className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#222229] bg-[#0a0b10] px-4 py-3"
                      >
                        <div>
                          <div className="text-sm font-semibold text-white">{m.name}</div>
                          <div className="text-xs text-[#8b94a0]">{m.email}</div>
                        </div>
                        <div className="flex items-center gap-2">
                          <select
                            value={m.role}
                            onChange={(e) =>
                              void updateMemberRole(m.id, e.target.value as TeamMember["role"])
                            }
                            className="nx-input py-1 text-xs"
                          >
                            <option value="Owner">Owner</option>
                            <option value="Editor">Editor</option>
                            <option value="Viewer">Viewer</option>
                            <option value="Invited">Invited</option>
                          </select>
                          <button
                            type="button"
                            onClick={() => void removeMember(m.id)}
                            className="rounded-lg p-1.5 text-[#8b94a0] hover:text-[#ff5d73]"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}

            {/* 11. API & DEVELOPERS */}
            {activeFeature === "api" && (
              <div className="space-y-5">
                <div className="rounded-xl border border-[#222229] bg-[#0a0b10] p-4">
                  <div className="mb-3 flex items-center justify-between">
                    <h4 className="text-sm font-bold text-white">Live API Health Check</h4>
                    <button
                      type="button"
                      disabled={healthBusy}
                      onClick={() => void handleHealthCheck()}
                      className="nx-chip inline-flex items-center gap-1.5 text-xs"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${healthBusy ? "animate-spin" : ""}`} />
                      Test /api/health
                    </button>
                  </div>
                  {healthResult && (
                    <pre className="overflow-x-auto rounded-lg border border-[#1c202a] bg-[#040508] p-3 font-mono text-xs text-[#34d399]">
                      {healthResult}
                    </pre>
                  )}
                </div>

                <div className="rounded-xl border border-[#222229] bg-[#0a0b10] p-4">
                  <h4 className="mb-3 text-sm font-bold text-white">
                    Vercel Serverless API Endpoints ({VERCEL_API_ENDPOINTS.length})
                  </h4>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {VERCEL_API_ENDPOINTS.map((ep) => (
                      <div
                        key={ep.path}
                        className="rounded-lg border border-[#1c1f29] bg-[#050609] p-2.5 text-xs"
                      >
                        <div className="flex items-center gap-2 font-mono">
                          <span className="rounded bg-[#38e0ff]/15 px-1.5 py-0.5 text-[10px] font-bold text-[#38e0ff]">
                            {ep.method}
                          </span>
                          <span className="truncate text-white">{ep.path}</span>
                        </div>
                        <div className="mt-1 text-[11px] text-[#8b94a0]">{ep.desc}</div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* 12. AUTOMATION */}
            {activeFeature === "auto" && (
              <div className="space-y-4">
                <div className="space-y-2.5">
                  {[
                    {
                      key: "autoIndex" as const,
                      title: "Auto-index uploaded files",
                      desc: "Automatically validate, extract, chunk, and embed every upload.",
                    },
                    {
                      key: "weeklyDigest" as const,
                      title: "Study Digest Generation",
                      desc: "Generate a fresh Gemini study deck from your indexed documents when triggered.",
                    },
                    {
                      key: "reembedOnEdit" as const,
                      title: "Embedding Integrity Audit",
                      desc: "Verify all stored document chunks carry valid embedding vector arrays.",
                    },
                  ].map((rule) => {
                    const current = profile?.automations ?? DEFAULT_AUTOMATIONS;
                    return (
                      <div
                        key={rule.key}
                        className="flex items-center justify-between gap-4 rounded-xl border border-[#222229] bg-[#0a0b10] p-4"
                      >
                        <div>
                          <div className="text-sm font-semibold text-white">{rule.title}</div>
                          <div className="text-xs text-[#8b94a0]">{rule.desc}</div>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={current[rule.key]}
                          onClick={() =>
                            void updateAutomations({
                              ...current,
                              [rule.key]: !current[rule.key],
                            }).catch((e) => showToast(e.message))
                          }
                          className={`nx-sw ${current[rule.key] ? "on" : ""}`}
                        />
                      </div>
                    );
                  })}
                </div>

                <button
                  type="button"
                  disabled={autoBusy}
                  onClick={async () => {
                    setAutoBusy(true);
                    try {
                      const lines = await runAutomationNow();
                      setAutoLog(lines);
                    } catch (err) {
                      showToast(err instanceof Error ? err.message : "Automation failed");
                    } finally {
                      setAutoBusy(false);
                    }
                  }}
                  className="nx-go inline-flex items-center gap-2 text-xs"
                >
                  {autoBusy ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Play className="h-4 w-4" />
                  )}
                  Run Automation Audit Now
                </button>

                {autoLog.length > 0 && (
                  <div className="rounded-xl border border-[#222229] bg-[#050609] p-4 font-mono text-xs text-[#34d399]">
                    {autoLog.map((line, i) => (
                      <div key={i}>{line}</div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* 13. SETTINGS & ACCOUNT PROFILE */}
            {activeFeature === "set" && (
              <div className="space-y-6">
                {/* Profile & Account Section */}
                <div className="rounded-xl border border-[#222229] bg-[#0a0b10] p-4">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h4 className="text-sm font-bold text-white">
                        {user ? "Profile & Cloud Sync" : "Workspace Profile"}
                      </h4>
                      <p className="text-xs text-[#8b94a0]">
                        {user ? (
                          <>
                            {user.email} ·{" "}
                            <span
                              className={
                                isEmailVerified ? "text-[#34d399]" : "text-[#ffb347]"
                              }
                            >
                              {isEmailVerified ? "Cloud sync active" : "Verification pending"}
                            </span>
                          </>
                        ) : (
                          "Guest workspace"
                        )}
                      </p>
                    </div>
                    {user ? (
                      <button
                        type="button"
                        onClick={() => void logout()}
                        className="nx-chip text-xs hover:border-[#ff5d73] hover:text-[#ff5d73]"
                      >
                        Sign out
                      </button>
                    ) : isFirebaseConfigured ? (
                      <button
                        type="button"
                        onClick={() => setAuthModalOpen(true)}
                        className="nx-chip text-xs text-[#38e0ff]"
                      >
                        Sign in
                      </button>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <input
                      type="text"
                      value={profileName}
                      onChange={(e) => setProfileName(e.target.value)}
                      placeholder="Display name"
                      className="nx-input flex-1 text-xs"
                    />
                    <button
                      type="button"
                      disabled={savingProfile || !profileName.trim()}
                      onClick={async () => {
                        setSavingProfile(true);
                        try {
                          await updateProfileDisplayName(profileName);
                        } catch (err) {
                          showToast(
                            err instanceof Error ? err.message : "Could not update profile"
                          );
                        } finally {
                          setSavingProfile(false);
                        }
                      }}
                      className="nx-go px-4 py-2 text-xs"
                    >
                      {savingProfile ? "Saving..." : "Update Name"}
                    </button>
                  </div>
                </div>

                {/* Verified Engine & Vector Store Status */}
                <div className="rounded-xl border border-[#222229] bg-[#0a0b10] p-4">
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                    <h4 className="text-sm font-bold text-white">Verified Backend &amp; Vector Store</h4>
                    <button
                      type="button"
                      onClick={() => void checkEngineHealth()}
                      className="nx-chip text-xs"
                    >
                      Verify Connection
                    </button>
                  </div>
                  <div className="grid gap-2 text-xs text-[#9cb0bc] sm:grid-cols-2">
                    <div>
                      Generation Model: <strong className="text-[#38e0ff]">{engineHealth.generationModel}</strong>
                    </div>
                    <div>
                      Embedding Model: <strong className="text-[#38e0ff]">{engineHealth.embeddingModel}</strong>
                    </div>
                    <div>
                      Vector Index:{" "}
                      <strong className="text-[#34d399]">
                        {isGuestMode ? "Cosine Vector Store" : "Firestore Vector Store"}
                      </strong>{" "}
                      (Qdrant: {engineHealth.qdrantConfigured ? "Configured" : "Not configured"})
                    </div>
                  </div>
                </div>

                {/* RAG Retrieval & Chunking Configuration */}
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    setSavingSettings(true);
                    try {
                      await updateSettings(draftSettings);
                    } catch (err) {
                      showToast(err instanceof Error ? err.message : "Could not save settings");
                    } finally {
                      setSavingSettings(false);
                    }
                  }}
                  className="space-y-4"
                >
                  <div className="grid gap-3 sm:grid-cols-2">
                    {[
                      { key: "hybridSearch" as const, label: "Hybrid Vector + Lexical Search" },
                      { key: "reranking" as const, label: "Relevance Reranking" },
                      { key: "citations" as const, label: "Inline [n] Source Citations" },
                      { key: "longContext" as const, label: "Long Context Window" },
                      { key: "strictGrounding" as const, label: "Strict Grounding Mode" },
                    ].map((toggle) => (
                      <div
                        key={toggle.key}
                        className="flex items-center justify-between rounded-xl border border-[#222229] bg-[#0a0b10] px-4 py-3"
                      >
                        <span className="text-xs font-medium text-white">{toggle.label}</span>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={draftSettings[toggle.key]}
                          onClick={() =>
                            setDraftSettings((s) => ({ ...s, [toggle.key]: !s[toggle.key] }))
                          }
                          className={`nx-sw ${draftSettings[toggle.key] ? "on" : ""}`}
                        />
                      </div>
                    ))}
                  </div>

                  <div className="grid gap-4 sm:grid-cols-2">
                    <label className="block rounded-xl border border-[#222229] bg-[#0a0b10] p-4">
                      <span className="text-xs text-[#8b94a0]">
                        Top-K Retrieved Chunks ({draftSettings.topK})
                      </span>
                      <input
                        type="range"
                        min={1}
                        max={12}
                        value={draftSettings.topK}
                        onChange={(e) =>
                          setDraftSettings((s) => ({ ...s, topK: Number(e.target.value) }))
                        }
                        className="mt-2 w-full accent-[#38e0ff]"
                      />
                    </label>

                    <label className="block rounded-xl border border-[#222229] bg-[#0a0b10] p-4">
                      <span className="text-xs text-[#8b94a0]">
                        Minimum Similarity Threshold ({draftSettings.minScore.toFixed(2)})
                      </span>
                      <input
                        type="range"
                        min={0}
                        max={0.85}
                        step={0.05}
                        value={draftSettings.minScore}
                        onChange={(e) =>
                          setDraftSettings((s) => ({ ...s, minScore: Number(e.target.value) }))
                        }
                        className="mt-2 w-full accent-[#38e0ff]"
                      />
                    </label>

                    <label className="block rounded-xl border border-[#222229] bg-[#0a0b10] p-4">
                      <span className="text-xs text-[#8b94a0]">
                        Chunk Size ({draftSettings.chunkSize} chars)
                      </span>
                      <input
                        type="range"
                        min={300}
                        max={2000}
                        step={50}
                        value={draftSettings.chunkSize}
                        onChange={(e) =>
                          setDraftSettings((s) => ({ ...s, chunkSize: Number(e.target.value) }))
                        }
                        className="mt-2 w-full accent-[#38e0ff]"
                      />
                    </label>

                    <label className="block rounded-xl border border-[#222229] bg-[#0a0b10] p-4">
                      <span className="text-xs text-[#8b94a0]">
                        Chunk Overlap ({draftSettings.chunkOverlap} chars)
                      </span>
                      <input
                        type="range"
                        min={0}
                        max={400}
                        step={20}
                        value={draftSettings.chunkOverlap}
                        onChange={(e) =>
                          setDraftSettings((s) => ({ ...s, chunkOverlap: Number(e.target.value) }))
                        }
                        className="mt-2 w-full accent-[#38e0ff]"
                      />
                    </label>
                  </div>

                  <button
                    type="submit"
                    disabled={savingSettings}
                    className="nx-go px-6 py-2.5 text-xs"
                  >
                    {savingSettings ? "Saving..." : "Save Settings"}
                  </button>
                </form>
              </div>
            )}
          </main>
        </div>
      </div>
    </div>
  );
};
