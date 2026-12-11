import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Timestamp,
} from "firebase/firestore";
import { db, handleFirestoreError, OperationType } from "../config/firebase";
import {
  DEFAULT_AUTOMATIONS,
  DEFAULT_INTEGRATIONS,
  DEFAULT_RAG_SETTINGS,
  type AutomationRules,
  type ChatMessage,
  type ChatSourceRef,
  type CitationRecord,
  type Conversation,
  type DocumentChunk,
  type DocumentCollection,
  type IntegrationConfig,
  type KnowledgeBase,
  type NexusDocument,
  type QueryLog,
  type RagSettings,
  type StudyCard,
  type StudyDeck,
  type SupportedFileType,
  type TeamMember,
  type UserProfile,
} from "../types/nexus";

function tsToIso(val: unknown): string {
  if (val && typeof val === "object" && "toDate" in val && typeof (val as Timestamp).toDate === "function") {
    return (val as Timestamp).toDate().toISOString();
  }
  if (typeof val === "string") return val;
  return new Date().toISOString();
}

function makeId(prefix: string): string {
  const rand =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID().replace(/-/g, "").slice(0, 16)
      : Math.random().toString(36).slice(2, 14);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

// --- User Profile ---

export async function ensureUserProfile(user: {
  uid: string;
  email: string | null;
  displayName: string | null;
  emailVerified: boolean;
}): Promise<UserProfile> {
  const path = `users/${user.uid}`;
  const userRef = doc(db, "users", user.uid);
  try {
    const snap = await getDoc(userRef);
    if (snap.exists()) {
      const data = snap.data();
      const mergedSettings = { ...DEFAULT_RAG_SETTINGS, ...(data.settings || {}) };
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
        uid: user.uid,
        email: String(data.email ?? user.email ?? ""),
        displayName: String(data.displayName ?? user.displayName ?? "NEXUS User"),
        settings: mergedSettings,
        integrations: { ...DEFAULT_INTEGRATIONS, ...(data.integrations || {}) },
        automations: { ...DEFAULT_AUTOMATIONS, ...(data.automations || {}) },
        createdAt: tsToIso(data.createdAt),
        updatedAt: tsToIso(data.updatedAt),
      };
    }

    const initial: UserProfile = {
      uid: user.uid,
      email: (user.email ?? "").slice(0, 254),
      displayName: (user.displayName ?? user.email?.split("@")[0] ?? "NEXUS User").slice(0, 120),
      settings: { ...DEFAULT_RAG_SETTINGS },
      integrations: { ...DEFAULT_INTEGRATIONS },
      automations: { ...DEFAULT_AUTOMATIONS },
    };

    if (user.emailVerified) {
      await setDoc(userRef, {
        ...initial,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return initial;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function updateUserProfilePatch(
  uid: string,
  patch: Partial<{
    displayName: string;
    settings: RagSettings;
    integrations: Record<string, IntegrationConfig>;
    automations: AutomationRules;
  }>
): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, "users", uid), {
      ...patch,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// --- Documents & Storage ---

export async function listUserDocuments(uid: string): Promise<NexusDocument[]> {
  const path = `users/${uid}/documents`;
  try {
    const q = query(
      collection(db, path),
      where("ownerId", "==", uid),
      orderBy("createdAt", "desc"),
      limit(100)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const x = d.data();
      return {
        id: d.id,
        ownerId: String(x.ownerId),
        name: String(x.name),
        fileType: x.fileType as SupportedFileType,
        sizeBytes: Number(x.sizeBytes ?? 0),
        chunkCount: Number(x.chunkCount ?? 0),
        storagePath: String(x.storagePath ?? ""),
        knowledgeBaseId: String(x.knowledgeBaseId ?? ""),
        status: (x.status as NexusDocument["status"]) ?? "indexed",
        preview: String(x.preview ?? ""),
        createdAt: tsToIso(x.createdAt),
        updatedAt: tsToIso(x.updatedAt),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function listUserChunks(uid: string): Promise<DocumentChunk[]> {
  const path = `users/${uid}/chunks`;
  try {
    const q = query(
      collection(db, path),
      where("ownerId", "==", uid),
      limit(600)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const x = d.data();
      return {
        id: d.id,
        ownerId: String(x.ownerId),
        documentId: String(x.documentId),
        documentName: String(x.documentName),
        knowledgeBaseId: String(x.knowledgeBaseId ?? ""),
        chunkIndex: Number(x.chunkIndex ?? 0),
        pageNumber: Number(x.pageNumber ?? 0),
        topic: String(x.topic ?? ""),
        text: String(x.text ?? ""),
        embedding: Array.isArray(x.embedding) ? (x.embedding as number[]) : [],
        tokenEstimate: Number(x.tokenEstimate ?? 1),
        createdAt: tsToIso(x.createdAt),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveDocumentAndChunks(params: {
  uid: string;
  file: File;
  resolvedFileName?: string;
  fileType: SupportedFileType;
  knowledgeBaseId: string;
  preview: string;
  chunks: Array<{
    chunkIndex: number;
    pageNumber: number;
    topic: string;
    text: string;
    embedding: number[];
    tokenEstimate: number;
  }>;
}): Promise<{ document: NexusDocument; chunks: DocumentChunk[] }> {
  const docId = makeId("doc");
  const safeName = (params.resolvedFileName || params.file.name).trim().slice(0, 200);
  const savedStoragePath = "firestore://chunks";

  const docPath = `users/${params.uid}/documents/${docId}`;
  const docRef = doc(db, "users", params.uid, "documents", docId);
  const nowIso = new Date().toISOString();

  try {
    await setDoc(docRef, {
      ownerId: params.uid,
      name: safeName,
      fileType: params.fileType,
      sizeBytes: params.file.size,
      chunkCount: params.chunks.length,
      storagePath: savedStoragePath,
      knowledgeBaseId: params.knowledgeBaseId.slice(0, 128),
      status: "indexed",
      preview: params.preview.slice(0, 400),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, docPath);
  }

  // Write chunks in batches of 40 (keeping payload well within Firestore batch limits)
  const createdChunks: DocumentChunk[] = [];
  const batchSize = 40;
  for (let i = 0; i < params.chunks.length; i += batchSize) {
    const slice = params.chunks.slice(i, i + batchSize);
    const batch = writeBatch(db);
    for (const ch of slice) {
      const chunkId = makeId("chk");
      const chunkRef = doc(db, "users", params.uid, "chunks", chunkId);
      batch.set(chunkRef, {
        ownerId: params.uid,
        documentId: docId,
        documentName: safeName,
        knowledgeBaseId: params.knowledgeBaseId.slice(0, 128),
        chunkIndex: ch.chunkIndex,
        pageNumber: ch.pageNumber,
        topic: ch.topic.slice(0, 160),
        text: ch.text.slice(0, 3900),
        embedding: ch.embedding,
        tokenEstimate: Math.max(1, ch.tokenEstimate),
        createdAt: serverTimestamp(),
      });
      createdChunks.push({
        id: chunkId,
        ownerId: params.uid,
        documentId: docId,
        documentName: safeName,
        knowledgeBaseId: params.knowledgeBaseId,
        chunkIndex: ch.chunkIndex,
        pageNumber: ch.pageNumber,
        topic: ch.topic,
        text: ch.text,
        embedding: ch.embedding,
        tokenEstimate: ch.tokenEstimate,
        createdAt: nowIso,
      });
    }
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `users/${params.uid}/chunks`);
    }
  }

  const document: NexusDocument = {
    id: docId,
    ownerId: params.uid,
    name: safeName,
    fileType: params.fileType,
    sizeBytes: params.file.size,
    chunkCount: createdChunks.length,
    storagePath: savedStoragePath,
    knowledgeBaseId: params.knowledgeBaseId,
    status: "indexed",
    preview: params.preview.slice(0, 400),
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  return { document, chunks: createdChunks };
}

export async function deleteDocumentAndChunks(
  uid: string,
  document: NexusDocument,
  chunkIds: string[]
): Promise<void> {
  // Delete chunks in batches
  for (let i = 0; i < chunkIds.length; i += 400) {
    const batch = writeBatch(db);
    chunkIds.slice(i, i + 400).forEach((cid) => {
      batch.delete(doc(db, "users", uid, "chunks", cid));
    });
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `users/${uid}/chunks`);
    }
  }

  try {
    await deleteDoc(doc(db, "users", uid, "documents", document.id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `users/${uid}/documents/${document.id}`);
  }
}

export async function renameDocumentAndChunks(
  uid: string,
  docId: string,
  newName: string,
  chunkIds: string[]
): Promise<void> {
  const cleanName = newName.trim().slice(0, 200);
  try {
    await updateDoc(doc(db, "users", uid, "documents", docId), {
      name: cleanName,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${uid}/documents/${docId}`);
  }

  for (let i = 0; i < chunkIds.length; i += 400) {
    const batch = writeBatch(db);
    chunkIds.slice(i, i + 400).forEach((cid) => {
      batch.update(doc(db, "users", uid, "chunks", cid), {
        documentName: cleanName,
      });
    });
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `users/${uid}/chunks`);
    }
  }
}

export async function reindexDocumentChunks(params: {
  uid: string;
  document: NexusDocument;
  oldChunkIds: string[];
  newChunks: Array<{
    chunkIndex: number;
    pageNumber: number;
    topic: string;
    text: string;
    embedding: number[];
    tokenEstimate: number;
  }>;
}): Promise<DocumentChunk[]> {
  const { uid, document, oldChunkIds, newChunks } = params;

  for (let i = 0; i < oldChunkIds.length; i += 400) {
    const batch = writeBatch(db);
    oldChunkIds.slice(i, i + 400).forEach((cid) => {
      batch.delete(doc(db, "users", uid, "chunks", cid));
    });
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `users/${uid}/chunks`);
    }
  }

  const created: DocumentChunk[] = [];
  const nowIso = new Date().toISOString();
  for (let i = 0; i < newChunks.length; i += 40) {
    const batch = writeBatch(db);
    for (const ch of newChunks.slice(i, i + 40)) {
      const chunkId = makeId("chk");
      batch.set(doc(db, "users", uid, "chunks", chunkId), {
        ownerId: uid,
        documentId: document.id,
        documentName: document.name,
        knowledgeBaseId: document.knowledgeBaseId.slice(0, 128),
        chunkIndex: ch.chunkIndex,
        pageNumber: ch.pageNumber,
        topic: ch.topic.slice(0, 160),
        text: ch.text.slice(0, 3900),
        embedding: ch.embedding,
        tokenEstimate: Math.max(1, ch.tokenEstimate),
        createdAt: serverTimestamp(),
      });
      created.push({
        id: chunkId,
        ownerId: uid,
        documentId: document.id,
        documentName: document.name,
        knowledgeBaseId: document.knowledgeBaseId,
        chunkIndex: ch.chunkIndex,
        pageNumber: ch.pageNumber,
        topic: ch.topic,
        text: ch.text,
        embedding: ch.embedding,
        tokenEstimate: ch.tokenEstimate,
        createdAt: nowIso,
      });
    }
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `users/${uid}/chunks`);
    }
  }

  try {
    await updateDoc(doc(db, "users", uid, "documents", document.id), {
      chunkCount: created.length,
      status: "indexed",
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${uid}/documents/${document.id}`);
  }

  return created;
}

// --- Conversations & Messages ---

export async function listConversations(uid: string): Promise<Conversation[]> {
  const path = `users/${uid}/conversations`;
  try {
    const q = query(
      collection(db, path),
      where("ownerId", "==", uid),
      orderBy("updatedAt", "desc"),
      limit(30)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const x = d.data();
      return {
        id: d.id,
        ownerId: String(x.ownerId),
        title: String(x.title),
        messageCount: Number(x.messageCount ?? 0),
        createdAt: tsToIso(x.createdAt),
        updatedAt: tsToIso(x.updatedAt),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createConversation(uid: string, title: string): Promise<Conversation> {
  const convId = makeId("conv");
  const path = `users/${uid}/conversations/${convId}`;
  const cleanTitle = title.trim().slice(0, 200) || "New conversation";
  try {
    await setDoc(doc(db, "users", uid, "conversations", convId), {
      ownerId: uid,
      title: cleanTitle,
      messageCount: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    const now = new Date().toISOString();
    return {
      id: convId,
      ownerId: uid,
      title: cleanTitle,
      messageCount: 0,
      createdAt: now,
      updatedAt: now,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteConversationAndMessages(uid: string, convId: string): Promise<void> {
  const msgPath = `users/${uid}/conversations/${convId}/messages`;
  try {
    const q = query(collection(db, msgPath), where("ownerId", "==", uid), limit(200));
    const snap = await getDocs(q);
    if (!snap.empty) {
      const batch = writeBatch(db);
      snap.docs.forEach((d) => batch.delete(d.ref));
      await batch.commit();
    }
    await deleteDoc(doc(db, "users", uid, "conversations", convId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `users/${uid}/conversations/${convId}`);
  }
}

export async function listConversationMessages(
  uid: string,
  convId: string
): Promise<ChatMessage[]> {
  const path = `users/${uid}/conversations/${convId}/messages`;
  try {
    const q = query(
      collection(db, path),
      where("ownerId", "==", uid),
      orderBy("createdAt", "asc"),
      limit(100)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const x = d.data();
      return {
        id: d.id,
        ownerId: String(x.ownerId),
        role: x.role === "user" ? "user" : "assistant",
        content: String(x.content ?? ""),
        groundedScore: Number(x.groundedScore ?? 0),
        latencyMs: Number(x.latencyMs ?? 0),
        sources: Array.isArray(x.sources) ? (x.sources as ChatSourceRef[]) : [],
        createdAt: tsToIso(x.createdAt),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function appendChatMessage(params: {
  uid: string;
  convId: string;
  role: "user" | "assistant";
  content: string;
  groundedScore: number;
  latencyMs: number;
  sources: ChatSourceRef[];
  nextMessageCount: number;
}): Promise<ChatMessage> {
  const msgId = makeId("msg");
  const msgPath = `users/${params.uid}/conversations/${params.convId}/messages/${msgId}`;
  const cleanContent = params.content.trim().slice(0, 12000) || "(empty)";
  const cleanSources = params.sources.slice(0, 20).map((s) => ({
    citationNumber: s.citationNumber,
    documentName: s.documentName.slice(0, 200),
    pageNumber: Math.max(0, s.pageNumber),
    score: Number(s.score),
    snippet: s.snippet.slice(0, 400),
  }));

  try {
    await setDoc(
      doc(db, "users", params.uid, "conversations", params.convId, "messages", msgId),
      {
        ownerId: params.uid,
        role: params.role,
        content: cleanContent,
        groundedScore: Math.max(0, Math.min(100, Math.round(params.groundedScore))),
        latencyMs: Math.max(0, Math.min(300000, Math.round(params.latencyMs))),
        sources: cleanSources,
        createdAt: serverTimestamp(),
      }
    );

    await updateDoc(doc(db, "users", params.uid, "conversations", params.convId), {
      messageCount: params.nextMessageCount,
      updatedAt: serverTimestamp(),
    });

    return {
      id: msgId,
      ownerId: params.uid,
      role: params.role,
      content: cleanContent,
      groundedScore: params.groundedScore,
      latencyMs: params.latencyMs,
      sources: cleanSources,
      createdAt: new Date().toISOString(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, msgPath);
  }
}

// --- Knowledge Bases ---

export async function listKnowledgeBases(uid: string): Promise<KnowledgeBase[]> {
  const path = `users/${uid}/knowledgeBases`;
  try {
    const q = query(
      collection(db, path),
      where("ownerId", "==", uid),
      orderBy("createdAt", "desc"),
      limit(30)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const x = d.data();
      return {
        id: d.id,
        ownerId: String(x.ownerId),
        name: String(x.name),
        description: String(x.description ?? ""),
        createdAt: tsToIso(x.createdAt),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createKnowledgeBaseDoc(
  uid: string,
  name: string,
  description: string
): Promise<KnowledgeBase> {
  const kbId = makeId("kb");
  const path = `users/${uid}/knowledgeBases/${kbId}`;
  try {
    await setDoc(doc(db, "users", uid, "knowledgeBases", kbId), {
      ownerId: uid,
      name: name.trim().slice(0, 120),
      description: description.trim().slice(0, 500),
      createdAt: serverTimestamp(),
    });
    return {
      id: kbId,
      ownerId: uid,
      name: name.trim().slice(0, 120),
      description: description.trim().slice(0, 500),
      createdAt: new Date().toISOString(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteKnowledgeBaseDoc(uid: string, kbId: string): Promise<void> {
  const path = `users/${uid}/knowledgeBases/${kbId}`;
  try {
    await deleteDoc(doc(db, "users", uid, "knowledgeBases", kbId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// --- Collections ---

export async function listCollections(uid: string): Promise<DocumentCollection[]> {
  const path = `users/${uid}/collections`;
  try {
    const q = query(
      collection(db, path),
      where("ownerId", "==", uid),
      orderBy("createdAt", "desc"),
      limit(50)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const x = d.data();
      return {
        id: d.id,
        ownerId: String(x.ownerId),
        name: String(x.name),
        documentIds: Array.isArray(x.documentIds) ? (x.documentIds as string[]) : [],
        createdAt: tsToIso(x.createdAt),
        updatedAt: tsToIso(x.updatedAt),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createCollectionDoc(
  uid: string,
  name: string
): Promise<DocumentCollection> {
  const colId = makeId("col");
  const path = `users/${uid}/collections/${colId}`;
  const cleanName = name.trim().slice(0, 120);
  try {
    await setDoc(doc(db, "users", uid, "collections", colId), {
      ownerId: uid,
      name: cleanName,
      documentIds: [],
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    const now = new Date().toISOString();
    return {
      id: colId,
      ownerId: uid,
      name: cleanName,
      documentIds: [],
      createdAt: now,
      updatedAt: now,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateCollectionDoc(
  uid: string,
  colId: string,
  documentIds: string[]
): Promise<void> {
  const path = `users/${uid}/collections/${colId}`;
  try {
    await updateDoc(doc(db, "users", uid, "collections", colId), {
      documentIds: documentIds.slice(0, 100),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteCollectionDoc(uid: string, colId: string): Promise<void> {
  const path = `users/${uid}/collections/${colId}`;
  try {
    await deleteDoc(doc(db, "users", uid, "collections", colId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// --- Citations & Query Logs ---

export async function listCitations(uid: string): Promise<CitationRecord[]> {
  const path = `users/${uid}/citations`;
  try {
    const q = query(
      collection(db, path),
      where("ownerId", "==", uid),
      orderBy("createdAt", "desc"),
      limit(60)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const x = d.data();
      return {
        id: d.id,
        ownerId: String(x.ownerId),
        question: String(x.question),
        documentName: String(x.documentName),
        pageNumber: Number(x.pageNumber ?? 0),
        snippet: String(x.snippet ?? ""),
        score: Number(x.score ?? 0),
        createdAt: tsToIso(x.createdAt),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveCitationDoc(
  uid: string,
  item: Omit<CitationRecord, "id" | "ownerId" | "createdAt">
): Promise<CitationRecord> {
  const citId = makeId("cit");
  const path = `users/${uid}/citations/${citId}`;
  try {
    await setDoc(doc(db, "users", uid, "citations", citId), {
      ownerId: uid,
      question: item.question.slice(0, 500),
      documentName: item.documentName.slice(0, 200),
      pageNumber: Math.max(0, item.pageNumber),
      snippet: item.snippet.slice(0, 2000),
      score: Math.max(0, Math.min(1, item.score)),
      createdAt: serverTimestamp(),
    });
    return {
      id: citId,
      ownerId: uid,
      ...item,
      createdAt: new Date().toISOString(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function listQueryLogs(uid: string): Promise<QueryLog[]> {
  const path = `users/${uid}/queryLogs`;
  try {
    const q = query(
      collection(db, path),
      where("ownerId", "==", uid),
      orderBy("createdAt", "desc"),
      limit(60)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const x = d.data();
      return {
        id: d.id,
        ownerId: String(x.ownerId),
        question: String(x.question),
        groundedScore: Number(x.groundedScore ?? 0),
        latencyMs: Number(x.latencyMs ?? 0),
        sourceLabels: Array.isArray(x.sourceLabels) ? (x.sourceLabels as string[]) : [],
        createdAt: tsToIso(x.createdAt),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveQueryLogDoc(
  uid: string,
  item: Omit<QueryLog, "id" | "ownerId" | "createdAt">
): Promise<QueryLog> {
  const logId = makeId("log");
  const path = `users/${uid}/queryLogs/${logId}`;
  try {
    await setDoc(doc(db, "users", uid, "queryLogs", logId), {
      ownerId: uid,
      question: item.question.slice(0, 500),
      groundedScore: Math.max(0, Math.min(100, Math.round(item.groundedScore))),
      latencyMs: Math.max(0, Math.min(300000, Math.round(item.latencyMs))),
      sourceLabels: item.sourceLabels.slice(0, 20),
      createdAt: serverTimestamp(),
    });
    return {
      id: logId,
      ownerId: uid,
      ...item,
      createdAt: new Date().toISOString(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

// --- Team Members ---

export async function listTeamMembers(uid: string): Promise<TeamMember[]> {
  const path = `users/${uid}/teamMembers`;
  try {
    const q = query(
      collection(db, path),
      where("ownerId", "==", uid),
      orderBy("createdAt", "asc"),
      limit(50)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const x = d.data();
      return {
        id: d.id,
        ownerId: String(x.ownerId),
        name: String(x.name),
        email: String(x.email),
        role: (x.role as TeamMember["role"]) ?? "Viewer",
        createdAt: tsToIso(x.createdAt),
        updatedAt: tsToIso(x.updatedAt),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function addTeamMemberDoc(
  uid: string,
  name: string,
  email: string,
  role: TeamMember["role"]
): Promise<TeamMember> {
  const memberId = makeId("mem");
  const path = `users/${uid}/teamMembers/${memberId}`;
  const cleanName = name.trim().slice(0, 120);
  const cleanEmail = email.trim().toLowerCase().slice(0, 254);
  try {
    await setDoc(doc(db, "users", uid, "teamMembers", memberId), {
      ownerId: uid,
      name: cleanName,
      email: cleanEmail,
      role,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    const now = new Date().toISOString();
    return {
      id: memberId,
      ownerId: uid,
      name: cleanName,
      email: cleanEmail,
      role,
      createdAt: now,
      updatedAt: now,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateTeamMemberRoleDoc(
  uid: string,
  memberId: string,
  role: TeamMember["role"]
): Promise<void> {
  const path = `users/${uid}/teamMembers/${memberId}`;
  try {
    await updateDoc(doc(db, "users", uid, "teamMembers", memberId), {
      role,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function removeTeamMemberDoc(uid: string, memberId: string): Promise<void> {
  const path = `users/${uid}/teamMembers/${memberId}`;
  try {
    await deleteDoc(doc(db, "users", uid, "teamMembers", memberId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// --- Study Decks ---

export async function listStudyDecks(uid: string): Promise<StudyDeck[]> {
  const path = `users/${uid}/studyDecks`;
  try {
    const q = query(
      collection(db, path),
      where("ownerId", "==", uid),
      orderBy("createdAt", "desc"),
      limit(20)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const x = d.data();
      return {
        id: d.id,
        ownerId: String(x.ownerId),
        title: String(x.title),
        cards: Array.isArray(x.cards) ? (x.cards as StudyCard[]) : [],
        createdAt: tsToIso(x.createdAt),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveStudyDeckDoc(
  uid: string,
  title: string,
  cards: StudyCard[]
): Promise<StudyDeck> {
  const deckId = makeId("deck");
  const path = `users/${uid}/studyDecks/${deckId}`;
  const cleanTitle = title.trim().slice(0, 160) || "Study Deck";
  const cleanCards = cards.slice(0, 50);
  try {
    await setDoc(doc(db, "users", uid, "studyDecks", deckId), {
      ownerId: uid,
      title: cleanTitle,
      cards: cleanCards,
      createdAt: serverTimestamp(),
    });
    return {
      id: deckId,
      ownerId: uid,
      title: cleanTitle,
      cards: cleanCards,
      createdAt: new Date().toISOString(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}
