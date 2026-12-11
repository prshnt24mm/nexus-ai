import React, { useEffect, useRef, useState } from "react";
import type { FeatureId, NavTab } from "../types/nexus";
import { useNexusData } from "../contexts/NexusDataContext";
import { PIPELINE_STEPS } from "../utils/featureCatalog";
import { getAvailableDocumentCount } from "../services/bundledDocuments";

interface OverviewPageProps {
  onNavigate: (tab: NavTab) => void;
  onOpenFeature: (feature: FeatureId) => void;
}

const OVERVIEW_FEATURES: Array<{
  id: FeatureId;
  title: string;
  desc: string;
  badge: string;
  svgPath: string;
}> = [
  {
    id: "chat",
    title: "AI Chat",
    desc: "Ask in plain language and get grounded answers.",
    badge: "Live",
    svgPath: "M4 5h16v11H9l-5 4z",
  },
  {
    id: "docs",
    title: "Documents",
    desc: "Upload, preview, rename, re-index and manage files.",
    badge: "Live",
    svgPath: "M7 3h7l4 4v14H7zM14 3v4h4",
  },
  {
    id: "kb",
    title: "Knowledge Base",
    desc: "Inspect chunks, embeddings and indexing stats.",
    badge: "Live",
    svgPath:
      "M4 6c0-1.7 3.6-3 8-3s8 1.3 8 3-3.6 3-8 3-8-1.3-8-3zM4 6v6c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6",
  },
  {
    id: "lab",
    title: "Research Lab",
    desc: "Rank passages across all documents with vector scores.",
    badge: "Live",
    svgPath: "M9 3h6M10 3v6l-5 9a2 2 0 0 0 2 3h10a2 2 0 0 0 2-3l-5-9V3",
  },
  {
    id: "study",
    title: "Study Assistant",
    desc: "Flashcards and quizzes generated from your docs.",
    badge: "Live",
    svgPath: "M2 9l10-5 10 5-10 5zM6 11v5c3 2 9 2 12 0v-5",
  },
  {
    id: "cols",
    title: "Collections",
    desc: "Group files by subject or project.",
    badge: "Live",
    svgPath: "M3 6h6l2 2h10v11H3z",
  },
  {
    id: "cit",
    title: "Sources & Citations",
    desc: "Every verified source your answers used.",
    badge: "Live",
    svgPath: "M7 7h4v5a4 4 0 0 1-4 4M15 7h4v5a4 4 0 0 1-4 4",
  },
  {
    id: "an",
    title: "Analytics",
    desc: "Real accuracy, speed and query activity.",
    badge: "Live",
    svgPath: "M5 20V10M12 20V4M19 20v-7",
  },
  {
    id: "integ",
    title: "Integrations",
    desc: "External OAuth connectors (coming soon).",
    badge: "Soon",
    svgPath: "M13 2L5 14h6l-1 8 8-12h-6z",
  },
  {
    id: "team",
    title: "Team Workspace",
    desc: "Manage workspace roles and collaborator directory.",
    badge: "Live",
    svgPath:
      "M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6M3 20c0-3 3-5 6-5s6 2 6 5M17 11a2.5 2.5 0 1 0 0-5M17 15c2.5 0 4 1.8 4 4",
  },
  {
    id: "auto",
    title: "Automation",
    desc: "Indexing checks and study digest rules.",
    badge: "Live",
    svgPath:
      "M20 11a8 8 0 0 0-14-4L4 9M4 4v5h5M4 13a8 8 0 0 0 14 4l2-2M20 20v-5h-5",
  },
  {
    id: "set",
    title: "Settings",
    desc: "Models, chunking, top-k and grounding options.",
    badge: "Live",
    svgPath: "M4 7h10M18 7h2M4 17h2M10 17h10M14 5v4M8 15v4",
  },
];

export const OverviewPage: React.FC<OverviewPageProps> = ({ onOpenFeature }) => {
  const { documents, chunks, queryLogs, uploadTasks, pipelineLogs } = useNexusData();
  const [activePipe, setActivePipe] = useState(0);
  const [heading, setHeading] = useState("Everything NEXUS can do");
  const cubeRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const target = "Everything NEXUS can do";
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setHeading(target);
      return;
    }
    const chars = "01<>/#$%&*+=";
    const t0 = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const p = Math.min(1, (now - t0) / 1000);
      let out = "";
      for (let i = 0; i < target.length; i++) {
        out +=
          target[i] === " " || i < target.length * p
            ? target[i]
            : chars[Math.floor(Math.random() * chars.length)];
      }
      setHeading(p < 1 ? out : target);
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  useEffect(() => {
    const id = window.setInterval(() => {
      setActivePipe((prev) => (prev + 1) % PIPELINE_STEPS.length);
    }, 700);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      if (!cubeRef.current) return;
      const ry = (e.clientX / window.innerWidth - 0.5) * 40;
      const rx = -(e.clientY / window.innerHeight - 0.5) * 40;
      cubeRef.current.style.transform = `rotateX(${rx.toFixed(1)}deg) rotateY(${ry.toFixed(1)}deg)`;
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    return () => window.removeEventListener("pointermove", onMove);
  }, []);

  const avgGrounded =
    queryLogs.length > 0
      ? `${(
          queryLogs.reduce((acc, q) => acc + q.groundedScore, 0) / queryLogs.length
        ).toFixed(1)}%`
      : "0%";
  const storageMb = (
    documents.reduce((acc, d) => acc + d.sizeBytes, 0) / (1024 * 1024)
  ).toFixed(2);
  const activeQueueCount = uploadTasks.filter(
    (t) => t.stage !== "done" && t.stage !== "error"
  ).length;
  const availableDocumentCount = getAvailableDocumentCount(documents);

  const stats = [
    { label: "Documents", value: String(availableDocumentCount) },
    { label: "Chunks", value: String(chunks.length) },
    { label: "Queries", value: String(queryLogs.length) },
    { label: "Grounded", value: avgGrounded },
    { label: "Storage", value: `${storageMb} MB` },
  ];

  const rowTitles = OVERVIEW_FEATURES.map((f) => f.title);

  return (
    <div className="vw wrap pt-[104px] pb-[70px]">
      <section className="grid grid-cols-1 items-center gap-5 pt-5 pb-3.5 md:grid-cols-[1fr_280px]">
        <div>
          <p className="k">Overview</p>
          <h1 className="max-w-[13ch] text-[clamp(34px,6vw,62px)] leading-[1.05] font-bold">
            {heading}
          </h1>
          <p className="mt-4 max-w-[48ch] text-[#8b94a0]">
            All features in one place. Upload documents and ask grounded questions right away — no
            sign-in required.
          </p>
        </div>

        <div className="mx-auto" aria-hidden="true">
          <div ref={cubeRef} className="scn-cube transition-transform duration-200">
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
      </section>

      {/* 5-Column Real Stat Strip */}
      <div className="sg mt-4">
        {stats.map((s) => (
          <div key={s.label} className="nx-card">
            <small>{s.label}</small>
            <b className="num tabular-nums">{s.value}</b>
            <i className="sg-bar" />
          </div>
        ))}
      </div>

      {/* Real Processing Queue & Recent Activity Strip */}
      <div className="mt-4 grid gap-4 md:grid-cols-2">
        <div className="nx-card p-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-white">Processing Queue</h3>
            <span className="text-xs text-[#38e0ff] tabular-nums">
              {activeQueueCount} active · {uploadTasks.length} recent
            </span>
          </div>
          {uploadTasks.length === 0 ? (
            <p className="mt-2 text-xs text-[#8b94a0]">
              Idle — no files currently processing. Open Documents to upload files.
            </p>
          ) : (
            <div className="mt-2.5 space-y-1.5">
              {uploadTasks.slice(0, 3).map((t) => (
                <div key={t.id} className="flex items-center justify-between gap-2 text-xs">
                  <span className="truncate text-[#dbe2ea]">{t.fileName}</span>
                  <span
                    className={
                      t.stage === "done"
                        ? "text-[#34d399]"
                        : t.stage === "error"
                        ? "text-[#ff5d73]"
                        : "text-[#38e0ff]"
                    }
                  >
                    {t.stage === "done"
                      ? "Indexed"
                      : t.stage === "error"
                      ? "Failed"
                      : `${t.progress}%`}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="nx-card p-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-white">Recent Activity</h3>
            <span className="text-xs text-[#8b94a0] tabular-nums">
              {pipelineLogs.length} events
            </span>
          </div>
          {pipelineLogs.length === 0 ? (
            <p className="mt-2 text-xs text-[#8b94a0]">
              No activity recorded yet. Upload a file or run a query to see live pipeline logs.
            </p>
          ) : (
            <div className="mt-2.5 space-y-1 font-mono text-[11px] text-[#34d399]">
              {pipelineLogs.slice(0, 3).map((log) => (
                <div key={log.id} className="truncate">
                  ▸ {log.timestamp} · {log.message}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Exact 4-Column 12 Feature Cards */}
      <div className="fg">
        {OVERVIEW_FEATURES.map((feat) => (
          <button
            key={feat.id}
            type="button"
            onClick={() => onOpenFeature(feat.id)}
            className="nx-card fg-card"
          >
            <em>{feat.badge}</em>
            <div className="gl">
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d={feat.svgPath} />
              </svg>
            </div>
            <h3>{feat.title}</h3>
            <p>{feat.desc}</p>
            <span className="o">Open feature &rarr;</span>
          </button>
        ))}
      </div>

      {/* Dual Marquee */}
      <div className="mq" aria-hidden="true">
        <div className="mq-row">
          {[...rowTitles, ...rowTitles].map((t, i) => (
            <span key={`ov1-${i}`}>{t}</span>
          ))}
        </div>
        <div className="mq-row rev">
          {[...rowTitles.slice().reverse(), ...rowTitles.slice().reverse()].map((t, i) => (
            <span key={`ov2-${i}`}>{t}</span>
          ))}
        </div>
      </div>

      {/* Pipeline Card with Conic Rotating Glow */}
      <div className="nx-card pl-glow mt-7 p-5">
        <h2 className="mb-3.5 text-lg font-bold">From document to grounded answer</h2>
        <div className="nx-flow">
          {PIPELINE_STEPS.map((step, idx) => (
            <React.Fragment key={step}>
              {idx > 0 && <span className="nx-ar" />}
              <div className={`nx-fn ${activePipe === idx ? "on" : ""}`}>
                <i>{idx + 1}</i>
                <span>{step}</span>
              </div>
            </React.Fragment>
          ))}
        </div>
      </div>
    </div>
  );
};
