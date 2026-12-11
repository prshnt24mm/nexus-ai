import type { FeatureId } from "../types/nexus";

export interface FeatureMeta {
  id: FeatureId;
  icon: string;
  title: string;
  shortDesc: string;
  accent: string;
}

export const NEXUS_FEATURES: FeatureMeta[] = [
  {
    id: "chat",
    icon: "💬",
    title: "AI Chat",
    shortDesc: "Multi-turn grounded Q&A over your documents with real [1] citations.",
    accent: "#38e0ff",
  },
  {
    id: "docs",
    icon: "📄",
    title: "Documents",
    shortDesc: "Upload, filter, re-index & delete PDF, DOCX, TXT, MD & CSV files.",
    accent: "#8b7cff",
  },
  {
    id: "kb",
    icon: "🧠",
    title: "Knowledge Base",
    shortDesc: "Organize isolated knowledge bases and inspect chunk distributions.",
    accent: "#ffb347",
  },
  {
    id: "lab",
    icon: "🔬",
    title: "Research Lab",
    shortDesc: "Run semantic vector + lexical search across chunks and compare sources.",
    accent: "#34d399",
  },
  {
    id: "study",
    icon: "🎓",
    title: "Study Assistant",
    shortDesc: "Generate AI flashcards and interactive quizzes directly from your files.",
    accent: "#38e0ff",
  },
  {
    id: "cols",
    icon: "🗂️",
    title: "Collections",
    shortDesc: "Group documents into reusable project collections.",
    accent: "#8b7cff",
  },
  {
    id: "cit",
    icon: "🔖",
    title: "Sources & Citations",
    shortDesc: "Audit and copy every source passage cited across your workspace.",
    accent: "#ffb347",
  },
  {
    id: "an",
    icon: "📊",
    title: "Analytics",
    shortDesc: "Real grounded score, average latency, and query history.",
    accent: "#34d399",
  },
  {
    id: "integ",
    icon: "🔌",
    title: "Integrations",
    shortDesc: "Configure Google Drive, Notion, Slack, and GitHub connectors.",
    accent: "#38e0ff",
  },
  {
    id: "team",
    icon: "👥",
    title: "Team Workspace",
    shortDesc: "Manage workspace collaborators, roles, and pending invites.",
    accent: "#8b7cff",
  },
  {
    id: "api",
    icon: "⚡",
    title: "API & Developers",
    shortDesc: "Vercel Serverless API endpoints and live health check.",
    accent: "#ffb347",
  },
  {
    id: "auto",
    icon: "🤖",
    title: "Automation",
    shortDesc: "Toggle auto-indexing & digest rules and run checks on demand.",
    accent: "#34d399",
  },
  {
    id: "set",
    icon: "⚙️",
    title: "Settings",
    shortDesc: "Profile & account settings, Top-K, min score, hybrid search & reranking.",
    accent: "#ff5d73",
  },
];

export const PIPELINE_STEPS = [
  "Upload file",
  "Validate type",
  "Extract text",
  "Smart chunking",
  "Gemini embeddings",
  "Stored embeddings",
  "Hybrid retrieval",
  "Cited answer",
];

export const MARQUEE_ROW_1 = [
  "PDF Extraction",
  "DOCX Parsing",
  "Markdown & CSV",
  "Gemini Embeddings",
  "Hybrid Vector Search",
  "Hybrid Lexical Ranking",
  "Real Inline Citations",
  "Firebase Auth Isolation",
];

export const MARQUEE_ROW_2 = [
  "Vercel Serverless APIs",
  "Optional Firebase Sync",
  "Strict Grounding Mode",
  "Study Flashcards & Quiz",
  "Zero Hardcoded Secrets",
  "Firestore Security Rules",
  "Real-Time SSE Streaming",
  "Automated Vitest Suite",
];
