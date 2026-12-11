import {
  DEFAULT_AUTOMATIONS,
  DEFAULT_INTEGRATIONS,
  DEFAULT_RAG_SETTINGS,
  type ChatMessage,
  type CitationRecord,
  type Conversation,
  type DocumentChunk,
  type DocumentCollection,
  type KnowledgeBase,
  type NexusDocument,
  type QueryLog,
  type StudyDeck,
  type TeamMember,
  type UserProfile,
} from "../types/nexus";

export interface GuestWorkspaceSnapshot {
  guestId: string;
  profile: UserProfile;
  documents: NexusDocument[];
  chunks: DocumentChunk[];
  conversations: Conversation[];
  messagesByConv: Record<string, ChatMessage[]>;
  knowledgeBases: KnowledgeBase[];
  collections: DocumentCollection[];
  citations: CitationRecord[];
  queryLogs: QueryLog[];
  teamMembers: TeamMember[];
  studyDecks: StudyDeck[];
}

const GUEST_ID_KEY = "nexus_guest_id_v1";
const WORKSPACE_PREFIX = "nexus_guest_workspace_v3_";

export function getOrCreateGuestId(): string {
  try {
    const existing = window.localStorage.getItem(GUEST_ID_KEY);
    if (existing && /^guest_[a-zA-Z0-9_-]{8,64}$/.test(existing)) {
      return existing;
    }
    const rand =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID().replace(/-/g, "").slice(0, 16)
        : Math.random().toString(36).slice(2, 14) + Date.now().toString(36);
    const id = `guest_${rand}`;
    window.localStorage.setItem(GUEST_ID_KEY, id);
    return id;
  } catch {
    return "guest_session";
  }
}

export function createEmptyGuestWorkspace(guestId = getOrCreateGuestId()): GuestWorkspaceSnapshot {
  const now = new Date().toISOString();
  return {
    guestId,
    profile: {
      uid: guestId,
      email: "",
      displayName: "Guest",
      createdAt: now,
      updatedAt: now,
      settings: { ...DEFAULT_RAG_SETTINGS },
      integrations: { ...DEFAULT_INTEGRATIONS },
      automations: { ...DEFAULT_AUTOMATIONS },
    },
    documents: [],
    chunks: [],
    conversations: [],
    messagesByConv: {},
    knowledgeBases: [],
    collections: [],
    citations: [],
    queryLogs: [],
    teamMembers: [],
    studyDecks: [],
  };
}

export function loadGuestWorkspace(guestId = getOrCreateGuestId()): GuestWorkspaceSnapshot {
  const storageKey = `${WORKSPACE_PREFIX}${guestId}`;
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) {
      const initial = createEmptyGuestWorkspace(guestId);
      saveGuestWorkspace(initial);
      return initial;
    }
    const parsed = JSON.parse(raw) as Partial<GuestWorkspaceSnapshot>;
    const fallback = createEmptyGuestWorkspace(guestId);
    const mergedSettings = {
      ...DEFAULT_RAG_SETTINGS,
      ...(parsed.profile?.settings || {}),
    };
    if (
      !mergedSettings.llmModel ||
      mergedSettings.llmModel === "gemini-4-hydrogen" ||
      mergedSettings.llmModel === "gemini-2.5-flash"
    ) {
      mergedSettings.llmModel = DEFAULT_RAG_SETTINGS.llmModel;
    }
    if (
      !mergedSettings.embeddingModel ||
      mergedSettings.embeddingModel === "gemini-embedding-2"
    ) {
      mergedSettings.embeddingModel = DEFAULT_RAG_SETTINGS.embeddingModel;
    }
    return {
      guestId,
      profile: parsed.profile
        ? {
            ...fallback.profile,
            ...parsed.profile,
            uid: guestId,
            settings: mergedSettings,
            integrations: {
              ...DEFAULT_INTEGRATIONS,
              ...(parsed.profile.integrations || {}),
            },
            automations: {
              ...DEFAULT_AUTOMATIONS,
              ...(parsed.profile.automations || {}),
            },
          }
        : fallback.profile,
      documents: Array.isArray(parsed.documents)
        ? parsed.documents.filter((d) => d.ownerId === guestId)
        : [],
      chunks: Array.isArray(parsed.chunks)
        ? parsed.chunks.filter((c) => c.ownerId === guestId)
        : [],
      conversations: Array.isArray(parsed.conversations)
        ? parsed.conversations.filter((c) => c.ownerId === guestId)
        : [],
      messagesByConv:
        parsed.messagesByConv && typeof parsed.messagesByConv === "object"
          ? parsed.messagesByConv
          : {},
      knowledgeBases: Array.isArray(parsed.knowledgeBases)
        ? parsed.knowledgeBases.filter((k) => k.ownerId === guestId)
        : [],
      collections: Array.isArray(parsed.collections)
        ? parsed.collections.filter((c) => c.ownerId === guestId)
        : [],
      citations: Array.isArray(parsed.citations)
        ? parsed.citations.filter((c) => c.ownerId === guestId)
        : [],
      queryLogs: Array.isArray(parsed.queryLogs)
        ? parsed.queryLogs.filter((q) => q.ownerId === guestId)
        : [],
      teamMembers: Array.isArray(parsed.teamMembers)
        ? parsed.teamMembers.filter((m) => m.ownerId === guestId)
        : [],
      studyDecks: Array.isArray(parsed.studyDecks)
        ? parsed.studyDecks.filter((s) => s.ownerId === guestId)
        : [],
    };
  } catch {
    return createEmptyGuestWorkspace(guestId);
  }
}

function compactSnapshotForStorage(snapshot: GuestWorkspaceSnapshot): GuestWorkspaceSnapshot {
  return {
    ...snapshot,
    chunks: snapshot.chunks.map((c) => ({
      ...c,
      embedding: Array.isArray(c.embedding)
        ? c.embedding.map((v) => Math.round(v * 10000) / 10000)
        : [],
    })),
  };
}

export function saveGuestWorkspace(snapshot: GuestWorkspaceSnapshot): {
  saved: boolean;
  quotaExceeded: boolean;
} {
  const storageKey = `${WORKSPACE_PREFIX}${snapshot.guestId}`;
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(compactSnapshotForStorage(snapshot)));
    return { saved: true, quotaExceeded: false };
  } catch {
    // Fallback: preserve all documents, chat history, collections & chunk text without vector arrays
    try {
      const textOnly: GuestWorkspaceSnapshot = {
        ...snapshot,
        chunks: snapshot.chunks.map((c) => ({ ...c, embedding: [] })),
      };
      window.localStorage.setItem(storageKey, JSON.stringify(textOnly));
      return { saved: true, quotaExceeded: true };
    } catch {
      return { saved: false, quotaExceeded: true };
    }
  }
}

export function clearGuestWorkspace(guestId = getOrCreateGuestId()): GuestWorkspaceSnapshot {
  const fresh = createEmptyGuestWorkspace(guestId);
  saveGuestWorkspace(fresh);
  return fresh;
}
