import React, { useState } from "react";
import { Bug, ChevronDown, ChevronUp } from "lucide-react";
import type { RagDebugTrace } from "../types/nexus";
import { hasSourcePage } from "../utils/ragMath";

interface RagDebugPanelProps {
  trace: RagDebugTrace | null;
}

/**
 * Developer-only RAG diagnostic inspector.
 * Strictly gated by `isDeveloperDebugAvailable` in NexusDataContext and server-side
 * authorization in /api/rag/generate.ts — never rendered for ordinary guest users.
 */
export const RagDebugPanel: React.FC<RagDebugPanelProps> = ({ trace }) => {
  const [expanded, setExpanded] = useState(false);

  return (
    <div className="mt-3 rounded-xl border border-[#38e0ff]/30 bg-[#05080f] text-xs text-[#cfd7e0]">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="flex w-full items-center justify-between px-3 py-2 text-left hover:bg-[#0a1320]/60"
      >
        <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold text-[#38e0ff]">
          <Bug className="h-3.5 w-3.5" />
          Developer RAG Debug
          {trace ? (
            <span className="font-normal text-[#8b94a0]">
              · intent={trace.intent} · model={trace.model} · {trace.totalLatencyMs} ms
            </span>
          ) : (
            <span className="font-normal text-[#8b94a0]">· send a query to inspect pipeline</span>
          )}
        </span>
        {expanded ? (
          <ChevronUp className="h-3.5 w-3.5 text-[#8b94a0]" />
        ) : (
          <ChevronDown className="h-3.5 w-3.5 text-[#8b94a0]" />
        )}
      </button>

      {expanded && (
        <div className="space-y-3 border-t border-[#1b2230] p-3 font-mono text-[11px]">
          {!trace ? (
            <p className="text-[#8b94a0]">No RAG execution captured yet in this session.</p>
          ) : (
            <>
              <div className="grid gap-2 sm:grid-cols-2">
                <div className="rounded-lg border border-[#1a222b] bg-[#070b12] p-2">
                  <div className="text-[10px] uppercase text-[#8b94a0]">Original Question</div>
                  <div className="mt-0.5 text-[#f3f5f8]">{trace.originalQuestion}</div>
                </div>
                <div className="rounded-lg border border-[#1a222b] bg-[#070b12] p-2">
                  <div className="text-[10px] uppercase text-[#8b94a0]">
                    Processed Query ({trace.intent}
                    {trace.isFollowUp ? " · follow-up" : ""})
                  </div>
                  <div className="mt-0.5 text-[#38e0ff]">{trace.processedQuery}</div>
                </div>
              </div>

              {trace.subQueries.length > 1 && (
                <div className="rounded-lg border border-[#1a222b] bg-[#070b12] p-2">
                  <div className="text-[10px] uppercase text-[#8b94a0]">
                    Sub-Queries Embedded ({trace.subQueries.length})
                  </div>
                  <ul className="mt-1 list-disc space-y-0.5 pl-4 text-[#dbe2ea]">
                    {trace.subQueries.map((sq, i) => (
                      <li key={i}>{sq}</li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="flex flex-wrap gap-2 text-[10px] text-[#9fb2c2]">
                <span className="rounded border border-[#1e2633] bg-[#0a0f18] px-2 py-0.5">
                  Model: <b className="text-[#f3f5f8]">{trace.model}</b>
                </span>
                <span className="rounded border border-[#1e2633] bg-[#0a0f18] px-2 py-0.5">
                  Embed: {trace.embeddingMs} ms
                </span>
                <span className="rounded border border-[#1e2633] bg-[#0a0f18] px-2 py-0.5">
                  Retrieve: {trace.retrievalMs} ms
                </span>
                <span className="rounded border border-[#1e2633] bg-[#0a0f18] px-2 py-0.5">
                  Rerank: {trace.rerankMs} ms
                </span>
                {typeof trace.ttftMs === "number" && trace.ttftMs > 0 && (
                  <span className="rounded border border-[#1e2633] bg-[#0a0f18] px-2 py-0.5">
                    TTFT: <b className="text-[#38e0ff]">{trace.ttftMs} ms</b>
                  </span>
                )}
                <span className="rounded border border-[#1e2633] bg-[#0a0f18] px-2 py-0.5">
                  Generate: {trace.generationMs} ms
                </span>
                <span className="rounded border border-[#1e2633] bg-[#0a0f18] px-2 py-0.5">
                  Total: <b className="text-[#34d399]">{trace.totalLatencyMs} ms</b>
                </span>
                <span className="rounded border border-[#1e2633] bg-[#0a0f18] px-2 py-0.5">
                  Docs: {trace.retrievedDocuments.join(", ") || "None"}
                </span>
              </div>

              {trace.error && (
                <div className="rounded-lg border border-[#ff5d73]/50 bg-[#ff5d73]/10 p-2 text-[#ffb3be]">
                  API Error: {trace.error}
                </div>
              )}

              <div>
                <div className="mb-1 text-[10px] uppercase text-[#8b94a0]">
                  Retrieved & Reranked Candidates ({trace.candidates.length})
                </div>
                <div className="max-h-48 space-y-1.5 overflow-y-auto pr-1">
                  {trace.candidates.map((c, idx) => (
                    <div
                      key={`${c.documentName}-${c.chunkIndex}-${idx}`}
                      className={`rounded-lg border p-2 ${
                        c.kept
                          ? "border-[#34d399]/35 bg-[#071510]"
                          : "border-[#ff5d73]/30 bg-[#17090d] opacity-75"
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-1 text-[10px]">
                        <span className="font-semibold text-[#f3f5f8]">
                          [{c.citationNumber}] {c.documentName}
                          {hasSourcePage(c.documentName, c.pageNumber)
                            ? ` · p.${c.pageNumber}`
                            : ""} · chunk #
                          {c.chunkIndex + 1}
                        </span>
                        <span className={c.kept ? "text-[#34d399]" : "text-[#ff5d73]"}>
                          {c.kept ? "KEPT" : "DROPPED"} · vec={c.semanticScore.toFixed(3)} · lex=
                          {c.lexicalScore.toFixed(3)} · hyb={c.combinedScore.toFixed(3)}
                          {typeof c.rerankScore === "number"
                            ? ` · rerank=${c.rerankScore.toFixed(3)}`
                            : ""}
                        </span>
                      </div>
                      {c.reason && (
                        <div className="mt-0.5 text-[10px] text-[#9fb2c2]">Reason: {c.reason}</div>
                      )}
                      <div className="mt-1 line-clamp-3 whitespace-pre-wrap text-[#cbd5e1]">
                        {c.text}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <div className="mb-1 text-[10px] uppercase text-[#8b94a0]">
                  Final Context Sent to Gemini ({trace.finalContext.length} chars)
                </div>
                <pre className="max-h-44 overflow-y-auto rounded-lg border border-[#1a222b] bg-[#030508] p-2 whitespace-pre-wrap text-[10px] text-[#9fb2c2]">
                  {trace.finalContext || "(No context sent — not found / pruned)"}
                </pre>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
};
