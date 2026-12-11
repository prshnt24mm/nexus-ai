import React, { useEffect, useRef, useState } from "react";
import { Check, Copy, Loader2, RefreshCw, Square, Trash2, Upload } from "lucide-react";
import { Dashboard3DStage } from "../components/Dashboard3DStage";
import { CitedMarkdown } from "../components/CitedMarkdown";
import { useAuth } from "../contexts/AuthContext";
import { useNexusData } from "../contexts/NexusDataContext";
import {
  DEFAULT_AUTOMATIONS,
  type FeatureId,
  type RetrievalHit,
} from "../types/nexus";
import { MARQUEE_ROW_1, MARQUEE_ROW_2 } from "../utils/featureCatalog";
import { fileTypeColor, formatBytes, hasSourcePage } from "../utils/ragMath";
import {
  getAvailableDocumentCount,
  getBundledDocumentNames,
} from "../services/bundledDocuments";

interface DashboardPageProps {
  onOpenFeature: (feature: FeatureId) => void;
}

const FLOW_STEPS = [
  "Document",
  "Parser",
  "Chunking",
  "Embedding",
  "Retrieval",
  "Context",
  "Model",
  "Answer",
] as const;

const DASH_12_FEATURES: Array<{
  id: FeatureId;
  glyph: string;
  title: string;
  desc: string;
  isNew?: boolean;
}> = [
  { id: "chat", glyph: "◌", title: "AI Chat", desc: "Grounded answers in plain language" },
  { id: "docs", glyph: "▤", title: "Documents", desc: "Upload, index and manage files" },
  { id: "kb", glyph: "◎", title: "Knowledge Base", desc: "Your files as one searchable brain" },
  { id: "lab", glyph: "⌕", title: "Research Lab", desc: "Ranked passages across all docs" },
  { id: "study", glyph: "✎", title: "Study Assistant", desc: "Flashcards and quizzes", isNew: true },
  { id: "cols", glyph: "▣", title: "Collections", desc: "Group documents by topic", isNew: true },
  { id: "cit", glyph: "❝", title: "Sources & Citations", desc: "Source passages; PDF pages when available", isNew: true },
  { id: "an", glyph: "◔", title: "Analytics", desc: "Usage, types and chunks", isNew: true },
  { id: "integ", glyph: "⚡", title: "Integrations", desc: "Drive, Notion, Slack, GitHub", isNew: true },
  { id: "team", glyph: "☰", title: "Team Workspace", desc: "Roles and invites", isNew: true },
  { id: "auto", glyph: "⟳", title: "Automation", desc: "Auto-index and weekly digests", isNew: true },
  { id: "set", glyph: "⚙", title: "Settings", desc: "Models, vector DB, top-k", isNew: true },
];

export const DashboardPage: React.FC<DashboardPageProps> = ({ onOpenFeature }) => {
  const { user } = useAuth();
  const {
    engineHealth,
    profile,
    documents,
    chunks,
    queryLogs,
    studyDecks,
    collections,
    teamMembers,
    pipelineLogs,
    uploadTasks,
    isStreaming,
    streamingText,
    uploadDocuments,
    removeDocument,
    askRag,
    cancelActiveQuery,
    generateStudyDeck,
    updateAutomations,
    runAutomationNow,
    showToast,
  } = useNexusData();

  const rootRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const featuresRef = useRef<HTMLDivElement | null>(null);
  const waveCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const welcomeName =
    user?.displayName || profile?.displayName || user?.email?.split("@")[0] || "Guest";
  const welcomeTarget = `Welcome back, ${welcomeName}`;
  const [heading, setHeading] = useState(welcomeTarget);

  const [activePipe, setActivePipe] = useState(0);
  const [question, setQuestion] = useState("");
  const [asking, setAsking] = useState(false);
  const [askError, setAskError] = useState<string | null>(null);
  const [lastResult, setLastResult] = useState<{
    answer: string;
    hits: RetrievalHit[];
    groundedScore: number;
    latencyMs: number;
    notFound: boolean;
  } | null>(null);
  const [activeCite, setActiveCite] = useState<number | null>(null);
  const [copiedCiteId, setCopiedCiteId] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [dragOver, setDragOver] = useState(false);

  const [cardIndex, setCardIndex] = useState(0);
  const [cardFlipped, setCardFlipped] = useState(false);
  const [generatingDeck, setGeneratingDeck] = useState(false);

  const [runningAuto, setRunningAuto] = useState(false);
  const [autoLogLines, setAutoLogLines] = useState<string[]>([]);

  // Scroll-reveal observer matching nexus-dashboard-v2 (.rv -> .rv.in)
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const nodes = Array.from(root.querySelectorAll<HTMLElement>(".rv"));
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      nodes.forEach((n) => n.classList.add("in"));
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          const el = entry.target as HTMLElement;
          const idx = nodes.indexOf(el);
          el.style.transitionDelay = `${Math.min(idx % 4, 3) * 80}ms`;
          el.classList.add("in");
          observer.unobserve(el);
        });
      },
      { threshold: 0.1 }
    );

    nodes.forEach((n) => observer.observe(n));
    return () => observer.disconnect();
  }, []);

  // Heading scramble animation matching nexus-dashboard-v2
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setHeading(welcomeTarget);
      return;
    }
    const chars = "01<>/#$%&*+=";
    const t0 = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const p = Math.min(1, (now - t0) / 1100);
      let out = "";
      for (let i = 0; i < welcomeTarget.length; i++) {
        out +=
          welcomeTarget[i] === " " || i < welcomeTarget.length * p
            ? welcomeTarget[i]
            : chars[Math.floor(Math.random() * chars.length)];
      }
      setHeading(p < 1 ? out : welcomeTarget);
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [welcomeTarget]);

  // Pipeline 8-step highlight
  useEffect(() => {
    const id = window.setInterval(() => {
      setActivePipe((prev) => (prev + 1) % FLOW_STEPS.length);
    }, 700);
    return () => window.clearInterval(id);
  }, []);

  // Live activity waveform canvas (smooth streaming visual anchored to real workspace metrics)
  useEffect(() => {
    const lv = waveCanvasRef.current;
    if (!lv) return;
    const lx = lv.getContext("2d");
    if (!lx) return;

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const recent = [...queryLogs].reverse().slice(-24);
    const baseline =
      recent.length > 0
        ? Math.max(
            0.22,
            Math.min(
              0.82,
              recent.reduce((acc, q) => acc + q.groundedScore, 0) / recent.length / 100
            )
          )
        : 0.35;

    const data: number[] = Array.from({ length: 80 }, (_, idx) => {
      if (recent.length > 1) {
        const mappedIdx = Math.floor((idx / 80) * recent.length);
        return Math.max(0.12, Math.min(0.92, recent[mappedIdx].groundedScore / 100));
      }
      return baseline;
    });

    let lw = 1;
    let phase = 0;
    const h = 150;

    const resize = () => {
      const r = lv.getBoundingClientRect();
      const d = Math.min(window.devicePixelRatio || 1, 2);
      lw = Math.max(1, r.width);
      lv.width = Math.max(1, lw * d);
      lv.height = h * d;
      lx.setTransform(d, 0, 0, d, 0, 0);
    };
    resize();

    const draw = () => {
      const gr = lx.createLinearGradient(0, 0, 0, h);
      gr.addColorStop(0, "rgba(56,224,255,.35)");
      gr.addColorStop(1, "rgba(56,224,255,0)");

      lx.clearRect(0, 0, lw, h);
      lx.beginPath();
      data.forEach((v, i) => {
        const x = (i / (data.length - 1)) * lw;
        const y = h - v * (h - 16) - 8;
        if (i) lx.lineTo(x, y);
        else lx.moveTo(x, y);
      });

      lx.strokeStyle = "#38e0ff";
      lx.lineWidth = 2;
      lx.shadowColor = "#38e0ff";
      lx.shadowBlur = 10;
      lx.stroke();
      lx.shadowBlur = 0;

      lx.lineTo(lw, h);
      lx.lineTo(0, h);
      lx.fillStyle = gr;
      lx.fill();

      const lastVal = data[data.length - 1];
      lx.fillStyle = "#ffb347";
      lx.beginPath();
      lx.arc(lw - 3, h - lastVal * (h - 16) - 8, 4, 0, Math.PI * 2);
      lx.fill();
    };

    draw();
    window.addEventListener("resize", resize);

    let timer = 0;
    if (!reducedMotion) {
      timer = window.setInterval(() => {
        phase += 0.22;
        const amp = recent.length > 0 ? 0.16 : 0.08;
        const nextVal = Math.max(
          0.1,
          Math.min(
            0.94,
            baseline + Math.sin(phase) * amp + Math.sin(phase * 2.3) * (amp * 0.5)
          )
        );
        data.push(nextVal);
        data.shift();
        draw();
      }, 140);
    }

    return () => {
      window.removeEventListener("resize", resize);
      window.clearInterval(timer);
    };
  }, [queryLogs]);

  const avgGrounded =
    queryLogs.length > 0
      ? Number(
          (
            queryLogs.reduce((acc, q) => acc + q.groundedScore, 0) / queryLogs.length
          ).toFixed(1)
        )
      : 0;
  const avgLatency =
    queryLogs.length > 0
      ? Math.round(queryLogs.reduce((acc, q) => acc + q.latencyMs, 0) / queryLogs.length)
      : 0;
  const lastQueryLatency = queryLogs[0]?.latencyMs ?? 0;

  const bundledDocumentNames = getBundledDocumentNames(documents);
  const availableDocumentCount = getAvailableDocumentCount(documents);
  const availableDocumentNames = [
    ...documents.map((document) => document.name),
    ...bundledDocumentNames,
  ];
  const fileTypeCounts = documents.reduce<Record<string, number>>((acc, d) => {
    acc[d.fileType] = (acc[d.fileType] || 0) + 1;
    return acc;
  }, {});
  fileTypeCounts.PDF = (fileTypeCounts.PDF || 0) + bundledDocumentNames.length;
  const fileTypeEntries = Object.entries(fileTypeCounts);
  const totalDocs = Math.max(1, availableDocumentCount);
  const maxDocChunks = Math.max(1, ...documents.map((d) => d.chunkCount));

  const embeddedChunkPct =
    chunks.length > 0
      ? Math.round(
          (chunks.filter((c) => Array.isArray(c.embedding) && c.embedding.length > 0).length /
            chunks.length) *
            100
        )
      : 0;
  const citedQueryPct =
    queryLogs.length > 0
      ? Math.round(
          (queryLogs.filter((q) => q.sourceLabels.length > 0).length / queryLogs.length) * 100
        )
      : 0;
  const indexedDocPct =
    availableDocumentCount > 0
      ? Math.round(
          ((documents.filter((d) => d.status === "indexed").length +
            bundledDocumentNames.length) /
            availableDocumentCount) *
            100
        )
      : 0;

  const dynamicPrompts =
    availableDocumentNames.length > 0
      ? [
          `Summarize ${availableDocumentNames[0]}`,
          `What are the key points in ${availableDocumentNames[0]}?`,
          ...(availableDocumentNames[1]
            ? [`Compare ${availableDocumentNames[0]} and ${availableDocumentNames[1]}`]
            : ["List the main definitions from my uploaded documents"]),
        ]
      : [];
  const recentDocuments = [
    ...documents.slice(0, 4).map((document) => ({ kind: "uploaded" as const, document })),
    ...bundledDocumentNames.map((name) => ({ kind: "shared" as const, name })),
  ].slice(0, 4);

  const runAsk = async (qText: string) => {
    const clean = qText.trim();
    if (!clean || asking || isStreaming) return;
    setQuestion(clean);
    setAsking(true);
    setAskError(null);
    setActiveCite(null);
    try {
      const res = await askRag(clean, { saveToConversation: true });
      if (!res.cancelled) {
        setLastResult(res);
      }
    } catch (err) {
      setAskError(err instanceof Error ? err.message : "Query failed.");
    } finally {
      setAsking(false);
    }
  };

  const handleUploadList = async (files: FileList | File[]) => {
    if (files.length === 0) return;
    setUploading(true);
    try {
      await uploadDocuments(files);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setUploading(false);
    }
  };

  const handleQuickUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    await handleUploadList(files);
    e.target.value = "";
  };

  const handleGenerateDeck = async () => {
    setGeneratingDeck(true);
    try {
      await generateStudyDeck();
      setCardIndex(0);
      setCardFlipped(false);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to generate study deck");
    } finally {
      setGeneratingDeck(false);
    }
  };

  const automations = profile?.automations ?? DEFAULT_AUTOMATIONS;
  const latestDeck = studyDecks[0];
  const cards = latestDeck?.cards ?? [];
  const currentCard = cards.length > 0 ? cards[cardIndex % cards.length] : null;
  const primaryCol = collections[0];
  const primaryColDocs = primaryCol
    ? documents.filter((d) => primaryCol.documentIds.includes(d.id))
    : [];
  const colCoveragePct =
    primaryCol && documents.length > 0
      ? Math.round((primaryColDocs.length / documents.length) * 100)
      : 0;

  const toggleAutomation = async (key: keyof typeof DEFAULT_AUTOMATIONS) => {
    try {
      await updateAutomations({ ...automations, [key]: !automations[key] });
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not save automation");
    }
  };

  const handleRunAutomation = async () => {
    setRunningAuto(true);
    try {
      const lines = await runAutomationNow();
      setAutoLogLines(lines.slice(0, 4));
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Automation check failed");
    } finally {
      setRunningAuto(false);
    }
  };

  const handleCopyCite = (id: string, text: string) => {
    navigator.clipboard?.writeText(text).catch(() => undefined);
    setCopiedCiteId(id);
    window.setTimeout(() => setCopiedCiteId(null), 1500);
  };

  let donutOffset = 0;
  const donutSegments = fileTypeEntries.map(([type, count]) => {
    const pct = (count / totalDocs) * 100;
    const seg = {
      type,
      count,
      color: fileTypeColor(type),
      pct,
      offset: donutOffset,
    };
    donutOffset += pct;
    return seg;
  });

  const avatarColors = ["#38e0ff", "#8b7cff", "#ffb347", "#34d399"];
  const activeUploadTask = uploadTasks.find(
    (t) => t.stage !== "done" && t.stage !== "error"
  );

  const engineLabel =
    engineHealth.status === "online"
      ? "Gemini configured"
      : engineHealth.status === "checking"
        ? "Checking API..."
        : engineHealth.status === "missing_key"
          ? "Gemini key missing"
          : "API offline";

  const featuredCitationLabel =
    availableDocumentNames.length > 0
      ? `${availableDocumentNames[0].replace(/\.[^.]+$/, "").slice(0, 14)} · p.1`
      : "Cited · p.1";

  return (
    <div ref={rootRef} className="vw wrap pt-[112px] pb-[110px]">
      {/* Dashboard v2 Header */}
      <div className="mb-[22px] flex flex-wrap items-end justify-between gap-3.5">
        <div>
          <p className="k mb-1.5">Dashboard</p>
          <h1 className="text-[clamp(28px,4.6vw,44px)] leading-[1.1] font-bold">{heading}</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            className="nx-chip"
            onClick={() => featuresRef.current?.scrollIntoView({ behavior: "smooth", block: "center" })}
          >
            ✦ All features
          </button>
          <span
            className="ok-pill"
            style={
              engineHealth.status === "online"
                ? undefined
                : {
                    borderColor:
                      engineHealth.status === "checking" ? "#38e0ff55" : "#ffb34766",
                    color: engineHealth.status === "checking" ? "#38e0ff" : "#ffb347",
                  }
            }
          >
            <i
              style={
                engineHealth.status === "online"
                  ? undefined
                  : {
                      background:
                        engineHealth.status === "checking" ? "#38e0ff" : "#ffb347",
                    }
              }
            />
            {engineLabel}
          </span>
        </div>
      </div>

      {/* Dashboard v2 4-Scene Interactive Three.js Stage */}
      <Dashboard3DStage
        docCount={availableDocumentCount}
        chunkCount={chunks.length}
        queryCount={queryLogs.length}
        featuredCitationLabel={featuredCitationLabel}
      />

      {/* 8-Step Pipeline Flow Strip */}
      <section className="nx-card rv mt-[18px] px-[18px] py-[14px]">
        <div className="nx-flow">
          {FLOW_STEPS.map((step, idx) => (
            <React.Fragment key={step}>
              {idx > 0 && <span className="nx-ar" />}
              <div className={`nx-fn ${activePipe === idx ? "on" : ""}`}>
                <i>{idx + 1}</i>
                <span>{step}</span>
              </div>
            </React.Fragment>
          ))}
        </div>
      </section>

      {/* 4 KPI Cards with Animated Cyan Sparklines */}
      <section className="mt-[18px] grid grid-cols-2 gap-[18px] lg:grid-cols-4">
        <div className="nx-card st-spark rv">
          <small className="text-[#8b94a0]">Documents</small>
          <b className="num block text-[34px] leading-[1.2] font-bold tabular-nums">
            {availableDocumentCount}
          </b>
          <svg viewBox="0 0 100 30">
            <polyline pathLength={1} points="0,24 15,20 30,22 45,14 60,16 75,8 100,4" />
          </svg>
        </div>
        <div className="nx-card st-spark rv">
          <small className="text-[#8b94a0]">Queries</small>
          <b className="num block text-[34px] leading-[1.2] font-bold tabular-nums">
            {queryLogs.length}
          </b>
          <svg viewBox="0 0 100 30">
            <polyline pathLength={1} points="0,26 15,18 30,24 45,10 60,14 75,6 100,8" />
          </svg>
        </div>
        <div className="nx-card st-spark rv">
          <small className="text-[#8b94a0]">Grounded answers</small>
          <b className="num block text-[34px] leading-[1.2] font-bold tabular-nums">
            {queryLogs.length > 0 ? `${avgGrounded}%` : "—"}
          </b>
          <svg viewBox="0 0 100 30">
            <polyline pathLength={1} points="0,20 15,22 30,12 45,16 60,8 75,10 100,5" />
          </svg>
        </div>
        <div className="nx-card st-spark rv">
          <small className="text-[#8b94a0]">Avg. response</small>
          <b className="num block text-[34px] leading-[1.2] font-bold tabular-nums">
            {queryLogs.length > 0 ? `${avgLatency} ms` : "—"}
          </b>
          <svg viewBox="0 0 100 30">
            <polyline pathLength={1} points="0,6 15,12 30,8 45,18 60,14 75,22 100,24" />
          </svg>
        </div>
      </section>

      {/* Ask Your Documents + Recent Documents */}
      <section className="mt-[18px] grid gap-[18px] lg:grid-cols-[1.25fr_1fr]">
        <div className="nx-card rv">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="text-lg font-bold">Ask your documents</h2>
              <p className="mb-3.5 text-[13px] text-[#8b94a0]">
                Ask general questions or get grounded answers from your files.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onOpenFeature("chat")}
              className="nx-chip text-xs"
            >
              Full chat →
            </button>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void runAsk(question);
            }}
            className="mt-1.5 mb-3 flex gap-2"
          >
            <input
              type="text"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder={
                availableDocumentCount > 0
                  ? "Ask a question..."
                  : "Ask NEXUS anything..."
              }
              className="nx-input flex-1 text-sm"
              disabled={asking || isStreaming}
            />
            {asking || isStreaming ? (
              <button
                type="button"
                onClick={cancelActiveQuery}
                className="nx-chip inline-flex items-center gap-1.5 border-[#ff5d73]/50 bg-[#ff5d73]/15 px-4 text-xs font-semibold text-[#ffb3be] hover:border-[#ff5d73] hover:text-white"
                title="Stop generating answer"
              >
                <Square className="h-3.5 w-3.5 fill-current" />
                Stop
              </button>
            ) : (
              <button type="submit" disabled={!question.trim()} className="nx-go">
                Ask
              </button>
            )}
          </form>

          {dynamicPrompts.length > 0 ? (
            <div className="flex flex-wrap gap-2">
              {dynamicPrompts.map((qp) => (
                <button
                  key={qp}
                  type="button"
                  className="nx-chip text-xs"
                  disabled={asking || isStreaming}
                  onClick={() => void runAsk(qp)}
                >
                  {qp}
                </button>
              ))}
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#8b94a0]">
              <span>No documents indexed yet.</span>
              <button
                type="button"
                onClick={() => onOpenFeature("docs")}
                className="nx-chip text-xs text-[#38e0ff]"
              >
                + Upload Documents
              </button>
            </div>
          )}

          {askError && (
            <div className="mt-3 rounded-xl border border-[#ff5d73]/40 bg-[#ff5d73]/10 px-3.5 py-2.5 text-xs text-[#ffb3be]">
              {askError}
            </div>
          )}

          {(asking || isStreaming || lastResult) && (
            <div className="mt-3.5 flex items-start gap-4 rounded-[14px] border border-[#222229] bg-black p-4">
              <div className="nx-rg">
                <svg viewBox="0 0 36 36">
                  <circle cx="18" cy="18" r="15.9" />
                  <circle
                    className="s"
                    cx="18"
                    cy="18"
                    r="15.9"
                    style={{
                      strokeDasharray: `${asking || isStreaming ? 30 : lastResult?.groundedScore ?? 0} 100`,
                    }}
                  />
                </svg>
                <b>{asking || isStreaming ? "…" : `${lastResult?.groundedScore ?? 0}%`}</b>
              </div>

              <div className="min-w-0 flex-1 text-sm">
                {asking || isStreaming ? (
                  streamingText ? (
                    <div>
                      <CitedMarkdown content={streamingText} />
                      <span
                        className="ml-1 inline-block h-3.5 w-1.5 animate-pulse bg-[#38e0ff] align-middle"
                        aria-hidden="true"
                      />
                    </div>
                  ) : (
                    <div className="flex items-center gap-2 text-[#38e0ff]">
                      <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
                      <span>
                        Embedding query, retrieving passages &amp; streaming cited answer...
                      </span>
                    </div>
                  )
                ) : (
                  lastResult && (
                    <>
                      <CitedMarkdown
                        content={lastResult.answer}
                        activeCitation={activeCite}
                        onSelectCitation={(n) => setActiveCite(n === activeCite ? null : n)}
                      />
                      <button
                        type="button"
                        onClick={() => void runAsk(lastResult.answer ? question : "")}
                        disabled={asking || isStreaming || !question.trim()}
                        className="mt-3 inline-flex items-center gap-1.5 rounded-md border border-[#222229] px-2.5 py-1 text-[11px] text-[#9cb0bc] transition hover:border-[#38e0ff]/60 hover:text-white disabled:opacity-50"
                        title="Generate the same answer again"
                      >
                        <RefreshCw className="h-3 w-3" />
                        Generate again
                      </button>
                      {!lastResult.notFound && lastResult.hits.length > 0 && (
                        <div className="mt-2.5 flex flex-wrap gap-1.5">
                          {lastResult.hits.map((hit) => (
                            <button
                              key={hit.chunkId}
                              type="button"
                              onClick={() =>
                                setActiveCite(
                                  activeCite === hit.citationNumber ? null : hit.citationNumber
                                )
                              }
                              className="rounded-full border border-[#38e0ff]/40 bg-[#38e0ff]/10 px-2.5 py-1 text-xs text-[#38e0ff] transition hover:bg-[#38e0ff]/20"
                            >
                              [{hit.citationNumber}] {hit.documentName}
                              {hasSourcePage(hit.documentName, hit.pageNumber)
                                ? ` · p.${hit.pageNumber}`
                                : ""}
                            </button>
                          ))}
                        </div>
                      )}
                      {activeCite !== null &&
                        lastResult.hits
                          .filter((h) => h.citationNumber === activeCite)
                          .map((h) => (
                            <div
                              key={h.chunkId}
                              className="mt-2.5 rounded-lg border border-[#38e0ff]/35 bg-[#071820] p-2.5 text-xs text-[#d6e4ec]"
                            >
                              <div className="mb-1 flex items-center justify-between gap-2">
                                <span className="font-semibold text-[#38e0ff]">
                                  [{h.citationNumber}] {h.documentName}
                                  {hasSourcePage(h.documentName, h.pageNumber)
                                    ? ` · p.${h.pageNumber}`
                                    : ""} (
                                  {Math.round(h.combinedScore * 100)}%)
                                </span>
                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleCopyCite(
                                        h.chunkId,
                                        `"${h.text}" — ${h.documentName}${
                                          hasSourcePage(h.documentName, h.pageNumber)
                                            ? `, p.${h.pageNumber}`
                                            : ""
                                        }`
                                      )
                                    }
                                    className="inline-flex items-center gap-1 rounded border border-[#222229] bg-[#0a0b10] px-2 py-0.5 text-[11px] text-[#cfd7e0] hover:border-[#38e0ff]"
                                  >
                                    {copiedCiteId === h.chunkId ? (
                                      <Check className="h-3 w-3 text-[#34d399]" />
                                    ) : (
                                      <Copy className="h-3 w-3" />
                                    )}
                                    {copiedCiteId === h.chunkId ? "Copied" : "Copy"}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => onOpenFeature("docs")}
                                    className="rounded border border-[#222229] bg-[#0a0b10] px-2 py-0.5 text-[11px] text-[#38e0ff] hover:border-[#38e0ff]"
                                  >
                                    Open doc
                                  </button>
                                </div>
                              </div>
                              <p className="leading-relaxed">{h.text}</p>
                            </div>
                          ))}
                    </>
                  )
                )}
              </div>
            </div>
          )}
        </div>

        {/* Recent Documents */}
        <div
          className={`nx-card rv transition ${
            dragOver ? "!border-[#38e0ff] !bg-[#071a22]" : ""
          }`}
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            if (e.dataTransfer.files?.length) {
              void handleUploadList(e.dataTransfer.files);
            }
          }}
        >
          <div className="mb-2 flex items-start justify-between gap-2">
            <div>
              <h2 className="text-lg font-bold">Recent documents</h2>
              <p className="text-[13px] text-[#8b94a0]">
                {dragOver ? "Drop files here to extract & embed" : "Indexed and ready"}
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept=".pdf,.docx,.txt,.md,.markdown,.csv"
                onChange={handleQuickUpload}
                className="hidden"
              />
              <button
                type="button"
                disabled={uploading}
                onClick={() => fileInputRef.current?.click()}
                className="nx-chip inline-flex items-center gap-1 text-xs"
              >
                {uploading ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Upload className="h-3.5 w-3.5" />
                )}
                {uploading ? "Indexing..." : "Upload"}
              </button>
              <button
                type="button"
                onClick={() => onOpenFeature("docs")}
                className="nx-chip text-xs"
              >
                Manage
              </button>
            </div>
          </div>

          {activeUploadTask && (
            <div className="mb-3 rounded-xl border border-[#38e0ff]/40 bg-[#071820] p-2.5 text-xs">
              <div className="flex items-center justify-between text-[#38e0ff]">
                <span className="truncate font-medium">{activeUploadTask.fileName}</span>
                <span className="tabular-nums">{activeUploadTask.progress}%</span>
              </div>
              <div className="mt-1 text-[11px] text-[#9cb0bc]">{activeUploadTask.message}</div>
              <div className="nx-bar mt-1.5">
                <i style={{ width: `${activeUploadTask.progress}%` }} />
              </div>
            </div>
          )}

          <ul className="m-0 p-0">
            {recentDocuments.map((item) =>
              item.kind === "uploaded" ? (
                <li key={item.document.id} className="nx-li">
                  <span
                    className="nx-ic"
                    style={{
                      background: `${fileTypeColor(item.document.fileType)}22`,
                      color: fileTypeColor(item.document.fileType),
                    }}
                  >
                    {item.document.fileType}
                  </span>
                  <button
                    type="button"
                    onClick={() => onOpenFeature("docs")}
                    className="min-w-0 flex-1 text-left"
                  >
                    <b className="block truncate font-medium text-[#f3f5f8] hover:text-[#38e0ff]">
                      {item.document.name}
                    </b>
                    <small className="text-[#8b94a0]">
                      {item.document.chunkCount} chunks · {formatBytes(item.document.sizeBytes)}
                    </small>
                  </button>
                  <button
                    type="button"
                    onClick={() => void removeDocument(item.document)}
                    className="rounded-lg p-1.5 text-[#8b94a0] transition hover:bg-[#ff5d73]/15 hover:text-[#ff5d73]"
                    title={`Delete ${item.document.name}`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </li>
              ) : (
                <li key={`shared-${item.name}`} className="nx-li">
                  <span className="nx-ic" style={{ background: "#38e0ff22", color: "#38e0ff" }}>
                    PDF
                  </span>
                  <a
                    href={`/documents/${encodeURIComponent(item.name)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-w-0 flex-1"
                  >
                    <b className="block truncate font-medium text-[#f3f5f8] hover:text-[#38e0ff]">
                      {item.name}
                    </b>
                    <small className="text-[#8b94a0]">Included PDF · searchable and study-ready</small>
                  </a>
                </li>
              )
            )}
            {recentDocuments.length === 0 && (
              <li className="py-6 text-center text-xs text-[#8b94a0]">
                No documents uploaded yet. Drag &amp; drop or click Upload to index PDF, DOCX, TXT,
                MD, or CSV files.
              </li>
            )}
          </ul>
        </div>
      </section>

      {/* Row 1 of 3-Column Cards: Analytics, Study Assistant, Automation */}
      <section className="mt-[18px] grid gap-[18px] md:grid-cols-3">
        {/* Analytics */}
        <div className="nx-card rv">
          <h2 className="text-lg font-bold">Analytics</h2>
          <p className="mb-3.5 text-[13px] text-[#8b94a0]">File types and chunks</p>
          <div className="flex items-center gap-[18px]">
            <svg className="nx-dn" viewBox="0 0 36 36">
              <circle
                cx="18"
                cy="18"
                r="15.9"
                style={{ stroke: "#222229", strokeDasharray: "100 0" }}
              />
              {donutSegments.map((seg) => (
                <circle
                  key={seg.type}
                  cx="18"
                  cy="18"
                  r="15.9"
                  style={{
                    stroke: seg.color,
                    strokeDashoffset: -seg.offset,
                    strokeDasharray: `${Math.max(1, seg.pct - 0.8)} ${100 - Math.max(1, seg.pct - 0.8)}`,
                  }}
                />
              ))}
            </svg>
            <div className="space-y-1 text-xs text-[#8b94a0]">
              {donutSegments.length === 0 ? (
                <span>No files indexed yet</span>
              ) : (
                donutSegments.map((seg) => (
                  <div key={seg.type} className="flex items-center gap-1.5">
                    <i className="h-2 w-2 rounded-full" style={{ background: seg.color }} />
                    <span>
                      {seg.type} · {seg.count}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="mt-3 space-y-2.5">
            {documents.slice(0, 4).map((d) => (
              <div key={d.id} className="text-xs">
                <div className="flex justify-between text-[#8b94a0]">
                  <span className="truncate pr-2">{d.name.slice(0, 22)}</span>
                  <span className="tabular-nums">{d.chunkCount}</span>
                </div>
                <div className="nx-bar">
                  <i style={{ width: `${Math.round((d.chunkCount / maxDocChunks) * 100)}%` }} />
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Study Assistant */}
        <div className="nx-card rv flex flex-col justify-between">
          <div>
            <h2 className="text-lg font-bold">Study assistant</h2>
            <p className="mb-3.5 text-[13px] text-[#8b94a0]">
              {currentCard
                ? "Tap the card to flip it"
                : `Generate flashcards from ${availableDocumentCount} available documents`}
            </p>
            {currentCard ? (
              <div
                className={`fc ${cardFlipped ? "flipped" : ""}`}
                style={{ height: 150 }}
                onClick={() => setCardFlipped((f) => !f)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    setCardFlipped((f) => !f);
                  }
                }}
              >
                <div className="fci">
                  <div className="fcf">{currentCard.question}</div>
                  <div className="fcb">{currentCard.answer}</div>
                </div>
              </div>
            ) : (
              <div className="flex h-[150px] items-center justify-center rounded-[14px] border border-dashed border-[#222229] px-4 text-center text-xs text-[#8b94a0]">
                  {availableDocumentCount > 0
                    ? "Click ✦ AI Deck to generate grounded flashcards from your available documents."
                    : "Upload at least one document, then click ✦ AI Deck."}
              </div>
            )}
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <button
                type="button"
                className="nx-chip text-xs"
                disabled={cards.length === 0}
                onClick={() => {
                  setCardFlipped(false);
                  setCardIndex((i) => (i + 1) % Math.max(1, cards.length));
                }}
              >
                Next card →
              </button>
              <small className="text-[#8b94a0] tabular-nums">
                {cards.length > 0 ? `${(cardIndex % cards.length) + 1} / ${cards.length}` : "0 / 0"}
              </small>
            </div>
            <button
              type="button"
              disabled={generatingDeck || availableDocumentCount === 0}
              onClick={() => void handleGenerateDeck()}
              className="nx-chip text-xs text-[#38e0ff] disabled:opacity-40"
            >
              {generatingDeck ? "Generating..." : "✦ AI Deck"}
            </button>
          </div>
        </div>

        {/* Automation */}
        <div className="nx-card rv">
          <h2 className="text-lg font-bold">Automation</h2>
          <p className="mb-3 text-[13px] text-[#8b94a0]">Runs in the background</p>
          <div>
            {[
              { key: "autoIndex" as const, label: "Auto-index new files" },
              { key: "weeklyDigest" as const, label: "Weekly study digest" },
              { key: "reembedOnEdit" as const, label: "Re-embed on edit" },
            ].map((item) => (
              <div
                key={item.key}
                className="flex items-center justify-between border-b border-[#222229] py-2.5 text-sm last:border-0"
              >
                <span>{item.label}</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={automations[item.key]}
                  aria-label={item.label}
                  onClick={() => void toggleAutomation(item.key)}
                  className={`nx-sw ${automations[item.key] ? "on" : ""}`}
                />
              </div>
            ))}
          </div>
          <button
            type="button"
            disabled={runningAuto}
            onClick={() => void handleRunAutomation()}
            className="nx-go mt-3 px-5 py-2.5 text-sm"
          >
            {runningAuto ? "Running..." : "Run now"}
          </button>
          {autoLogLines.length > 0 && (
            <div className="mt-2.5 font-mono text-xs leading-relaxed text-[#34d399]">
              {autoLogLines.map((line, i) => (
                <div key={i}>✓ {line}</div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Row 2 of 3-Column Cards: Integrations, Team Workspace, Collections */}
      <section className="mt-[18px] grid gap-[18px] md:grid-cols-3">
        <div className="nx-card rv cursor-pointer" onClick={() => onOpenFeature("integ")}>
          <h2 className="text-lg font-bold">Integrations</h2>
          <p className="mb-3.5 text-[13px] text-[#8b94a0]">Connect your sources</p>
          <div className="flex flex-wrap gap-2">
            {["Google Drive", "Notion", "Slack", "GitHub"].map((name) => (
              <span key={name} className="nx-chip text-xs">
                {name}
              </span>
            ))}
          </div>
        </div>

        <div className="nx-card rv cursor-pointer" onClick={() => onOpenFeature("team")}>
          <h2 className="text-lg font-bold">Team workspace</h2>
          <p className="mb-3.5 text-[13px] text-[#8b94a0]">
            {teamMembers.length > 0
              ? teamMembers
                  .map((m) => m.name)
                  .slice(0, 3)
                  .join(" · ")
              : `${welcomeName} · Click to invite`}
          </p>
          <div className="nx-av">
            {teamMembers.length > 0 ? (
              teamMembers.slice(0, 3).map((m, i) => (
                <span
                  key={m.id}
                  style={{
                    background: avatarColors[i % avatarColors.length],
                    animationDelay: `${i * 0.3}s`,
                  }}
                >
                  {m.name[0]?.toUpperCase() || "N"}
                </span>
              ))
            ) : (
              <span style={{ background: "#38e0ff", animationDelay: "0s" }}>
                {welcomeName[0]?.toUpperCase() || "N"}
              </span>
            )}
            <span style={{ background: "#34d399", animationDelay: "0.6s" }}>+</span>
          </div>
        </div>

        <div className="nx-card rv cursor-pointer" onClick={() => onOpenFeature("cols")}>
          <h2 className="text-lg font-bold">Collections</h2>
          <p className="mb-3.5 text-[13px] text-[#8b94a0]">
            {primaryCol
              ? `${primaryCol.name} · ${primaryColDocs.length} documents`
              : "Group documents by topic"}
          </p>
          <div className="flex flex-wrap gap-1.5">
            {primaryColDocs.slice(0, 2).map((d) => (
              <span key={d.id} className="nx-chip text-xs">
                {d.name}
              </span>
            ))}
          </div>
          <div className="nx-bar mt-4">
            <i style={{ width: `${colCoveragePct}%` }} />
          </div>
          <small className="mt-1 block text-[#8b94a0] tabular-nums">
            {primaryCol ? `${colCoveragePct}% of library grouped` : "0 collections"}
          </small>
        </div>
      </section>

      {/* Everything in NEXUS — Exact 12-Feature .dft Grid */}
      <div ref={featuresRef} className="mt-9">
        <h2 className="rv mx-1 mb-1.5 text-[26px] font-bold">Everything in NEXUS</h2>
        <p className="rv mx-1 mb-4 text-[#8b94a0]">All 12 features, one tap away.</p>
        <section className="dft">
          {DASH_12_FEATURES.map((f) => (
            <button key={f.id} type="button" onClick={() => onOpenFeature(f.id)}>
              <span className="gl">{f.glyph}</span>
              {f.isNew && <span className="nw">NEW</span>}
              <b>{f.title}</b>
              <small>{f.desc}</small>
            </button>
          ))}
        </section>
      </div>

      {/* Live Activity + Engine Log */}
      <section className="mt-[18px] grid gap-[18px] lg:grid-cols-[1.25fr_1fr]">
        <div className="nx-card rv">
          <h2 className="text-lg font-bold">Live activity</h2>
          <p className="mb-3 text-[13px] text-[#8b94a0]">
            Real-time pipeline telemetry &amp; groundedness wave
          </p>
          <canvas ref={waveCanvasRef} className="block h-[150px] w-full" />
          <div className="mt-2 flex items-center justify-between text-xs text-[#8b94a0]">
            <span>
              Latency{" "}
              <b className="text-[#38e0ff] tabular-nums">
                {lastQueryLatency > 0 ? `${lastQueryLatency} ms` : "—"}
              </b>
            </span>
            <span>
              Queries{" "}
              <b className="text-[#34d399] tabular-nums">{queryLogs.length}</b>
            </span>
          </div>
        </div>

        <div className="nx-card rv">
          <h2 className="text-lg font-bold">Engine log</h2>
          <p className="mb-3 text-[13px] text-[#8b94a0]">Streaming from the RAG pipeline</p>
          <div className="h-[164px] overflow-y-auto font-mono text-xs leading-[1.7] text-[#34d399]">
            {pipelineLogs.length === 0 ? (
              <div className="text-[#8b94a0]">
                ▸ Ready — upload a document or ask a question to stream live pipeline events.
              </div>
            ) : (
              pipelineLogs.slice(0, 8).map((log) => (
                <div key={log.id} className="truncate">
                  ▸ {log.timestamp} · {log.message}
                </div>
              ))
            )}
          </div>
        </div>
      </section>

      {/* Knowledge Core with 3D Orbiting Neon Cube */}
      <section className="nx-card rv mt-[18px] grid grid-cols-1 items-center gap-[34px] overflow-hidden md:grid-cols-[auto_1fr]">
        <div className="mx-auto">
          <div className="scn-cube" aria-hidden="true">
            <div className="nx-cube">
              <div>◌</div>
              <div>▤</div>
              <div>◎</div>
              <div>⌕</div>
              <div>✎</div>
              <div>❝</div>
            </div>
            <i className="orb o1" />
            <i className="orb o2" />
            <i className="orb o3" />
          </div>
        </div>

        <div>
          <p className="k mb-1">Knowledge core</p>
          <h2 className="text-[26px] font-bold">Every file, one searchable brain</h2>
          <p className="mt-2 mb-3.5 text-[#8b94a0]">
            Hybrid search, ranking and citations work together on your indexed passages.
          </p>

          {[
            { label: "Retrieval embedding coverage", pct: embeddedChunkPct },
            { label: "Citation coverage", pct: citedQueryPct },
            { label: "Index freshness", pct: indexedDocPct },
          ].map((metric) => (
            <div key={metric.label} className="mt-2.5 text-xs">
              <div className="flex justify-between text-[#8b94a0]">
                <span>{metric.label}</span>
                <span className="tabular-nums">{metric.pct}%</span>
              </div>
              <div className="nx-bar">
                <i style={{ width: `${metric.pct}%` }} />
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Dual Marquee */}
      <div className="mq" aria-hidden="true">
        <div className="mq-row">
          {[...MARQUEE_ROW_1, ...MARQUEE_ROW_1].map((item, i) => (
            <span key={`dm1-${i}`}>{item}</span>
          ))}
        </div>
        <div className="mq-row rev">
          {[...MARQUEE_ROW_2, ...MARQUEE_ROW_2].map((item, i) => (
            <span key={`dm2-${i}`}>{item}</span>
          ))}
        </div>
      </div>

      {/* How NEXUS Works — 4-Step Animated Horizontal Timeline */}
      <section className="nx-card rv mt-[22px]">
        <p className="k mb-1">How NEXUS works</p>
        <h2 className="mb-[22px] text-[26px] font-bold">
          Four steps from files to a cited answer
        </h2>
        <div className="stp">
          <i className="ln" />
          <div style={{ ["--d" as string]: "0.3s" }}>
            <b>1</b>
            <h3>Upload</h3>
            <small>Add PDF, DOCX, TXT, MD or CSV files.</small>
          </div>
          <div style={{ ["--d" as string]: "0.8s" }}>
            <b>2</b>
            <h3>Index</h3>
            <small>Text is chunked and embedded.</small>
          </div>
          <div style={{ ["--d" as string]: "1.3s" }}>
            <b>3</b>
            <h3>Ask</h3>
            <small>Question in plain language.</small>
          </div>
          <div style={{ ["--d" as string]: "1.8s" }}>
            <b>4</b>
            <h3>Verify</h3>
            <small>See the source passage and PDF page when available.</small>
          </div>
        </div>
      </section>

      {/* Closing Gradient Statement */}
      <div className="rv mt-20 mb-2.5 text-center">
        <h2 className="text-[clamp(30px,6vw,62px)] leading-[1.08] font-bold">
          Answers you can <span className="gt">check.</span>
        </h2>
        <p className="mt-2.5 text-[#8b94a0]">NEXUS RAG AI · Upload · Ask · Verify</p>
      </div>
    </div>
  );
};
