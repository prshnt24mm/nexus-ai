export type SupportedFileType = "PDF" | "DOCX" | "TXT" | "MD" | "CSV";

export type FeatureId =
  | "chat"
  | "docs"
  | "kb"
  | "lab"
  | "study"
  | "cols"
  | "cit"
  | "an"
  | "integ"
  | "team"
  | "api"
  | "auto"
  | "set";

export type NavTab = "home" | "over" | "dash";

export interface RagSettings {
  hybridSearch: boolean;
  reranking: boolean;
  citations: boolean;
  longContext: boolean;
  topK: number;
  minScore: number;
  chunkSize: number;
  chunkOverlap: number;
  strictGrounding: boolean;
  llmModel: string;
  embeddingModel: string;
  functionsBaseUrl: string;
}

export type UploadStage =
  | "validating"
  | "extracting"
  | "chunking"
  | "embedding"
  | "indexing"
  | "done"
  | "error";

export interface UploadTask {
  id: string;
  fileName: string;
  fileSize: number;
  fileType: string;
  stage: UploadStage;
  progress: number;
  message: string;
  error?: string;
  knowledgeBaseId: string;
  file?: File;
}

export interface EngineHealthState {
  status: "checking" | "online" | "missing_key" | "offline";
  runtime: string;
  vectorStore: string;
  qdrantConfigured: boolean;
  streamingEnabled?: boolean;
  generationModel: string;
  embeddingModel: string;
  lastChecked: string | null;
}

export interface IntegrationConfig {
  connected: boolean;
  workspaceUrl?: string;
  lastChecked?: string;
}

export interface AutomationRules {
  autoIndex: boolean;
  weeklyDigest: boolean;
  reembedOnEdit: boolean;
}

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  settings: RagSettings;
  integrations: Record<string, IntegrationConfig>;
  automations: AutomationRules;
  createdAt?: string;
  updatedAt?: string;
}

export interface NexusDocument {
  id: string;
  ownerId: string;
  name: string;
  fileType: SupportedFileType;
  sizeBytes: number;
  chunkCount: number;
  storagePath: string;
  knowledgeBaseId: string;
  status: "processing" | "indexed" | "error";
  contentHash?: string;
  preview: string;
  createdAt: string;
  updatedAt: string;
}

export interface DocumentChunk {
  id: string;
  ownerId: string;
  documentId: string;
  documentName: string;
  knowledgeBaseId: string;
  chunkIndex: number;
  pageNumber: number;
  topic: string;
  text: string;
  embedding: number[];
  tokenEstimate: number;
  createdAt: string;
}

export type RagQuestionIntent =
  | "factual"
  | "explanation"
  | "detailed_explanation"
  | "summary"
  | "comparison"
  | "step_by_step"
  | "formula_numerical"
  | "multi_doc"
  | "general_chat"
  | "coding"
  | "writing"
  | "data_analysis"
  | "study"
  | "mcq"
  | "ambiguous";

export interface RetrievalHit {
  citationNumber: number;
  chunkId: string;
  documentId: string;
  documentName: string;
  chunkIndex: number;
  pageNumber: number;
  topic: string;
  text: string;
  semanticScore: number;
  lexicalScore: number;
  combinedScore: number;
  rerankScore?: number;
  rerankReason?: string;
}

export interface RagDebugCandidate {
  citationNumber: number;
  documentName: string;
  pageNumber: number;
  chunkIndex: number;
  semanticScore: number;
  lexicalScore: number;
  combinedScore: number;
  rerankScore?: number;
  kept: boolean;
  reason?: string;
  text: string;
}

export interface RagDebugTrace {
  timestamp: string;
  originalQuestion: string;
  processedQuery: string;
  subQueries: string[];
  intent: RagQuestionIntent;
  isFollowUp: boolean;
  retrievedDocuments: string[];
  candidates: RagDebugCandidate[];
  finalContext: string;
  model: string;
  embeddingMs: number;
  retrievalMs: number;
  rerankMs: number;
  ttftMs?: number;
  generationMs: number;
  totalLatencyMs: number;
  notFound: boolean;
  error?: string;
}

export interface ChatSourceRef {
  citationNumber: number;
  documentId?: string;
  documentName: string;
  pageNumber: number;
  score: number;
  snippet: string;
}

export interface ChatMessage {
  id: string;
  ownerId: string;
  role: "user" | "assistant";
  content: string;
  groundedScore: number;
  latencyMs: number;
  sources: ChatSourceRef[];
  createdAt: string;
}

export interface Conversation {
  id: string;
  ownerId: string;
  title: string;
  messageCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface KnowledgeBase {
  id: string;
  ownerId: string;
  name: string;
  description: string;
  createdAt: string;
}

export interface DocumentCollection {
  id: string;
  ownerId: string;
  name: string;
  documentIds: string[];
  createdAt: string;
  updatedAt: string;
}

export interface CitationRecord {
  id: string;
  ownerId: string;
  question: string;
  documentName: string;
  pageNumber: number;
  snippet: string;
  score: number;
  createdAt: string;
}

export interface QueryLog {
  id: string;
  ownerId: string;
  question: string;
  groundedScore: number;
  latencyMs: number;
  sourceLabels: string[];
  createdAt: string;
}

export interface TeamMember {
  id: string;
  ownerId: string;
  name: string;
  email: string;
  role: "Owner" | "Editor" | "Viewer" | "Invited";
  createdAt: string;
  updatedAt: string;
}

export interface StudyCard {
  question: string;
  answer: string;
  source: string;
  options?: string[];
}

export interface StudyDeck {
  id: string;
  ownerId: string;
  title: string;
  cards: StudyCard[];
  createdAt: string;
}

export interface PipelineLogEntry {
  id: string;
  timestamp: string;
  message: string;
}

export interface ExportManifest {
  fileCount: number;
  totalBytes: number;
  files: Array<{
    path: string;
    sizeBytes: number;
    category: string;
  }>;
}

export const DEFAULT_RAG_SETTINGS: RagSettings = {
  hybridSearch: true,
  reranking: true,
  citations: true,
  longContext: true,
  topK: 5,
  minScore: 0.28,
  chunkSize: 1000,
  chunkOverlap: 180,
  strictGrounding: true,
  llmModel: "gemini-3.5-flash-lite",
  embeddingModel: "gemini-embedding-001",
  functionsBaseUrl: "",
};

export const DEFAULT_INTEGRATIONS: Record<string, IntegrationConfig> = {
  "Google Drive": { connected: false },
  Notion: { connected: false },
  Slack: { connected: false },
  GitHub: { connected: false },
};

export const DEFAULT_AUTOMATIONS: AutomationRules = {
  autoIndex: true,
  weeklyDigest: false,
  reembedOnEdit: true,
};
