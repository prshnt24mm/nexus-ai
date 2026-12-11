import React from "react";

interface CitedMarkdownProps {
  content: string;
  onSelectCitation?: (citationNumber: number) => void;
  activeCitation?: number | null;
}

function renderInline(
  text: string,
  onSelectCitation?: (citationNumber: number) => void,
  activeCitation?: number | null
): React.ReactNode[] {
  const tokenRegex = /(\[\d+\]|\*\*[^*]+\*\*|`[^`]+`|\*[^*\n]+\*)/g;
  const parts = text.split(tokenRegex);

  return parts.map((part, idx) => {
    if (!part) return null;

    const citeMatch = part.match(/^\[(\d+)\]$/);
    if (citeMatch) {
      const num = Number(citeMatch[1]);
      const isActive = activeCitation === num;
      return (
        <button
          key={`cite-${idx}`}
          type="button"
          onClick={() => onSelectCitation?.(num)}
          className={`mx-0.5 inline-flex items-center justify-center rounded-md px-1.5 py-0.5 text-[11px] font-semibold tabular-nums transition-all align-baseline ${
            isActive
              ? "bg-[#38e0ff] text-[#001018] shadow-[0_0_12px_#38e0ff88]"
              : "bg-[#38e0ff]/15 text-[#38e0ff] border border-[#38e0ff]/40 hover:bg-[#38e0ff]/25"
          }`}
          title={`Inspect source [${num}]`}
        >
          [{num}]
        </button>
      );
    }

    if (part.startsWith("**") && part.endsWith("**")) {
      return (
        <strong key={`bold-${idx}`} className="font-semibold text-[#f3f5f8]">
          {part.slice(2, -2)}
        </strong>
      );
    }

    if (part.startsWith("`") && part.endsWith("`")) {
      return (
        <code
          key={`code-${idx}`}
          className="rounded border border-[#222229] bg-[#0a1318] px-1.5 py-0.5 font-mono text-[12px] text-[#38e0ff]"
        >
          {part.slice(1, -1)}
        </code>
      );
    }

    if (part.startsWith("*") && part.endsWith("*") && part.length > 2) {
      return (
        <em key={`em-${idx}`} className="italic text-[#e2e8f0]">
          {part.slice(1, -1)}
        </em>
      );
    }

    return <React.Fragment key={`txt-${idx}`}>{part}</React.Fragment>;
  });
}

function isTableRow(line: string): boolean {
  const trimmed = line.trim();
  return trimmed.startsWith("|") && trimmed.endsWith("|") && trimmed.split("|").length >= 3;
}

function isTableSeparator(line: string): boolean {
  const trimmed = line.trim();
  return /^\|(?:\s*:?-+:?\s*\|)+$/.test(trimmed);
}

function parseTableCells(line: string): string[] {
  return line
    .trim()
    .slice(1, -1)
    .split("|")
    .map((c) => c.trim());
}

export const CitedMarkdown: React.FC<CitedMarkdownProps> = ({
  content,
  onSelectCitation,
  activeCitation,
}) => {
  const lines = content.replace(/\r\n/g, "\n").split("\n");
  const blocks: React.ReactNode[] = [];

  let ulItems: string[] = [];
  let olItems: string[] = [];
  let tableRows: string[][] = [];
  let inCodeFence = false;
  let codeLines: string[] = [];

  const flushUl = (keyPrefix: string) => {
    if (ulItems.length === 0) return;
    blocks.push(
      <ul
        key={`${keyPrefix}-ul`}
        className="my-2 list-disc space-y-1.5 pl-5 text-[14px] leading-relaxed text-[#dbe2ea]"
      >
        {ulItems.map((item, i) => (
          <li key={`${keyPrefix}-uli-${i}`}>
            {renderInline(item, onSelectCitation, activeCitation)}
          </li>
        ))}
      </ul>
    );
    ulItems = [];
  };

  const flushOl = (keyPrefix: string) => {
    if (olItems.length === 0) return;
    blocks.push(
      <ol
        key={`${keyPrefix}-ol`}
        className="my-2 list-decimal space-y-1.5 pl-5 text-[14px] leading-relaxed text-[#dbe2ea]"
      >
        {olItems.map((item, i) => (
          <li key={`${keyPrefix}-oli-${i}`}>
            {renderInline(item, onSelectCitation, activeCitation)}
          </li>
        ))}
      </ol>
    );
    olItems = [];
  };

  const flushTable = (keyPrefix: string) => {
    if (tableRows.length === 0) return;
    const header = tableRows[0];
    const body = tableRows.slice(1);
    blocks.push(
      <div
        key={`${keyPrefix}-tbl`}
        className="my-2.5 overflow-x-auto rounded-lg border border-[#222834] bg-[#070a10]"
      >
        <table className="w-full border-collapse text-left text-[13px]">
          <thead>
            <tr className="border-b border-[#222834] bg-[#0c141d]">
              {header.map((cell, ci) => (
                <th
                  key={`${keyPrefix}-th-${ci}`}
                  className="px-3 py-2 font-semibold text-[#38e0ff]"
                >
                  {renderInline(cell, onSelectCitation, activeCitation)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {body.map((row, ri) => (
              <tr
                key={`${keyPrefix}-tr-${ri}`}
                className="border-b border-[#181d26] last:border-b-0"
              >
                {row.map((cell, ci) => (
                  <td
                    key={`${keyPrefix}-td-${ri}-${ci}`}
                    className="px-3 py-2 align-top leading-relaxed text-[#dbe2ea]"
                  >
                    {renderInline(cell, onSelectCitation, activeCitation)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
    tableRows = [];
  };

  const flushAll = (keyPrefix: string) => {
    flushUl(keyPrefix);
    flushOl(keyPrefix);
    flushTable(keyPrefix);
  };

  lines.forEach((rawLine, index) => {
    const line = rawLine.trim();

    if (line.startsWith("```")) {
      flushAll(`fence-${index}`);
      if (inCodeFence) {
        blocks.push(
          <pre
            key={`codeblk-${index}`}
            className="my-2 overflow-x-auto rounded-lg border border-[#1f2633] bg-[#06090f] p-3 font-mono text-[12px] leading-relaxed text-[#38e0ff]"
          >
            <code>{codeLines.join("\n")}</code>
          </pre>
        );
        codeLines = [];
        inCodeFence = false;
      } else {
        inCodeFence = true;
      }
      return;
    }

    if (inCodeFence) {
      codeLines.push(rawLine);
      return;
    }

    if (!line) {
      flushAll(`b-${index}`);
      return;
    }

    if (isTableRow(line)) {
      flushUl(`t-${index}`);
      flushOl(`t-${index}`);
      if (!isTableSeparator(line)) {
        tableRows.push(parseTableCells(line));
      }
      return;
    } else if (tableRows.length > 0) {
      flushTable(`t-${index}`);
    }

    const bulletMatch = line.match(/^[-*•]\s+(.*)$/);
    if (bulletMatch) {
      flushOl(`ul-${index}`);
      ulItems.push(bulletMatch[1]);
      return;
    }

    const numberedMatch = line.match(/^\d+\.\s+(.*)$/);
    if (numberedMatch) {
      flushUl(`ol-${index}`);
      olItems.push(numberedMatch[1]);
      return;
    }

    flushAll(`p-${index}`);

    if (line.startsWith("#### ")) {
      blocks.push(
        <h5 key={`h5-${index}`} className="mt-2.5 mb-1 text-[13px] font-semibold text-[#e2e8f0]">
          {renderInline(line.slice(5), onSelectCitation, activeCitation)}
        </h5>
      );
      return;
    }

    if (line.startsWith("### ")) {
      blocks.push(
        <h4 key={`h4-${index}`} className="mt-3 mb-1 text-[14px] font-semibold text-[#f3f5f8]">
          {renderInline(line.slice(4), onSelectCitation, activeCitation)}
        </h4>
      );
      return;
    }

    if (line.startsWith("## ")) {
      blocks.push(
        <h3 key={`h3-${index}`} className="mt-3 mb-1.5 text-[15px] font-semibold text-[#38e0ff]">
          {renderInline(line.slice(3), onSelectCitation, activeCitation)}
        </h3>
      );
      return;
    }

    if (line.startsWith("# ")) {
      blocks.push(
        <h3 key={`h2-${index}`} className="mt-3 mb-1.5 text-[16px] font-bold text-[#f3f5f8]">
          {renderInline(line.slice(2), onSelectCitation, activeCitation)}
        </h3>
      );
      return;
    }

    blocks.push(
      <p key={`p-${index}`} className="my-1.5 text-[14px] leading-relaxed text-[#dbe2ea]">
        {renderInline(line, onSelectCitation, activeCitation)}
      </p>
    );
  });

  if (inCodeFence && codeLines.length > 0) {
    blocks.push(
      <pre
        key="codeblk-end"
        className="my-2 overflow-x-auto rounded-lg border border-[#1f2633] bg-[#06090f] p-3 font-mono text-[12px] leading-relaxed text-[#38e0ff]"
      >
        <code>{codeLines.join("\n")}</code>
      </pre>
    );
  }
  flushAll("end");

  return <div className="space-y-1 break-words">{blocks}</div>;
};
