import React, { useEffect, useState } from "react";

export const Book3D: React.FC = () => {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setOpen(true), 1100);
    return () => window.clearTimeout(timer);
  }, []);

  return (
    <div className="scene">
      <div
        className="bkw"
        id="rig"
        title="Click to open or close the NEXUS book"
        role="button"
        tabIndex={0}
        onClick={() => setOpen((prev) => !prev)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            setOpen((prev) => !prev);
          }
        }}
      >
        <div className={`bk${open ? " open" : ""}`}>
          <div className="bb" />
          <div className="bs" />
          {[0, 1, 2, 3, 4, 5].map((z) => (
            <i
              key={`sl-${z}`}
              className="sl"
              style={{ ["--z" as string]: z } as React.CSSProperties}
            />
          ))}
          {[0, 1, 2, 3, 4].map((i) => (
            <div
              key={`fp-${i}`}
              className="fp"
              style={{ ["--i" as string]: i } as React.CSSProperties}
            >
              <div className="pf">
                <u /><u /><u /><u /><u /><u /><u />
              </div>
              <div className="pk">
                <u /><u /><u /><u /><u /><u />
              </div>
            </div>
          ))}
          <div className="cv">
            <div className="cf">
              <span className="lg">N</span>
              <b>NEXUS</b>
              <small>RAG AI</small>
            </div>
            <div className="ci" />
          </div>
        </div>
      </div>
    </div>
  );
};
