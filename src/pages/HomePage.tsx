import React, { useEffect, useRef } from "react";
import { HomePageGalaxy } from "../components/HomePageGalaxy";
import type { FeatureId, NavTab } from "../types/nexus";
import "./home-upgraded.css";

interface HomePageProps {
  onNavigate: (tab: NavTab) => void;
  onOpenFeature: (feature: FeatureId) => void;
}

const STICKY_STEPS = [
  {
    k: 0,
    tag: "Step 1: Upload",
    tagClass: "tg",
    title: "Add your documents",
    body: "PDF, DOCX and Markdown files go into one knowledge base.",
  },
  {
    k: 1,
    tag: "Step 2: Index",
    tagClass: "tg a",
    title: "NEXUS reads every page",
    body: "Pages are split and embedded so they can be searched by meaning, not just keywords.",
  },
  {
    k: 2,
    tag: "Step 3: Ask",
    tagClass: "tg r",
    title: "Ask in your own words",
    body: "Hybrid search and reranking find the best passages.",
  },
  {
    k: 3,
    tag: "Step 4: Verify",
    tagClass: "tg p",
    title: "Check the sources",
    body: "Answers cite supporting passages and show PDF page references when available.",
  },
];

const HERO_LINE_ONE = "Ask your documents anything.";
const HERO_LINE_TWO = "Upload. Ask. Verify.";

function animatedHeadingLine(text: string, start: number, secondary = false) {
  let characterOffset = 0;
  return (
    <span
      className={`hero-line${secondary ? " hero-line-secondary" : ""}`}
      aria-hidden="true"
    >
      {text.split(" ").map((word, wordIndex) => {
        const wordStart = characterOffset;
        characterOffset += word.length + 1;
        return (
          <React.Fragment key={`${start}-${wordIndex}-${word}`}>
            {wordIndex > 0 ? " " : null}
            <span className="hero-word">
              {Array.from(word).map((character, index) => {
                const order = start + wordStart + index;
                return (
                  <span
                    key={`${order}-${character}`}
                    className="hero-char"
                    style={
                      {
                        "--letter-in": `${250 + order * 20}ms`,
                        "--letter-wave": `${4000 + order * 110}ms`,
                      } as React.CSSProperties
                    }
                  >
                    {character}
                  </span>
                );
              })}
            </span>
          </React.Fragment>
        );
      })}
    </span>
  );
}

export const HomePage: React.FC<HomePageProps> = ({ onNavigate }) => {
  const expandRef = useRef<HTMLDivElement | null>(null);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const tunnelRef = useRef<HTMLElement | null>(null);
  const heroRef = useRef<HTMLElement | null>(null);
  const previewQuestionRef = useRef<HTMLSpanElement | null>(null);
  const previewAnswerRef = useRef<HTMLSpanElement | null>(null);
  const previewSourceRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    document.body.dataset.nexusHome = "true";
    return () => {
      delete document.body.dataset.nexusHome;
    };
  }, []);

  useEffect(() => {
    const section = expandRef.current;
    const mc = cardRef.current;
    if (!section || !mc) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      section.classList.add("flat");
      mc.style.setProperty("--p", "1");
      mc.style.setProperty("--t1", "0");
      mc.style.setProperty("--t2", "1");
      return;
    }

    const onScroll = () => {
      const rect = section.getBoundingClientRect();
      const progress = Math.min(
        1,
        Math.max(0, -rect.top / Math.max(1, section.offsetHeight - window.innerHeight))
      );
      mc.style.setProperty("--p", progress.toFixed(4));
      mc.style.setProperty(
        "--t1",
        Math.max(0, 1 - Math.min(1, progress * 3)).toFixed(3)
      );
      mc.style.setProperty(
        "--t2",
        Math.min(1, Math.max(0, (progress - 0.5) * 3.5)).toFixed(3)
      );
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, []);

  useEffect(() => {
    const question = previewQuestionRef.current;
    const answer = previewAnswerRef.current;
    const source = previewSourceRef.current;
    if (!question || !answer || !source) return;

    const questionText = "Example: ask about an uploaded document.";
    const answerText = "Answers are grounded in retrieved passages.";
    const sourceText = "Example preview · sources shown when available";
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      question.textContent = questionText;
      answer.textContent = answerText;
      source.textContent = sourceText;
      return;
    }

    let active = true;
    const timers = new Set<number>();
    const schedule = (callback: () => void, delay: number) => {
      const timer = window.setTimeout(() => {
        timers.delete(timer);
        if (active) callback();
      }, delay);
      timers.add(timer);
    };
    const typeText = (
      element: HTMLElement,
      text: string,
      interval: number,
      onComplete: () => void
    ) => {
      let index = 0;
      const row = element.parentElement;
      row?.classList.add("nx-home-preview-typing");
      const next = () => {
        index += 1;
        element.textContent = text.slice(0, index);
        if (index < text.length) schedule(next, interval);
        else {
          row?.classList.remove("nx-home-preview-typing");
          onComplete();
        }
      };
      next();
    };
    const run = () => {
      question.parentElement?.classList.remove("nx-home-preview-typing");
      answer.parentElement?.classList.remove("nx-home-preview-typing");
      question.textContent = "";
      answer.textContent = "";
      source.textContent = "";
      typeText(question, questionText, 38, () => {
        schedule(() => {
          typeText(answer, answerText, 16, () => {
            source.textContent = sourceText;
            schedule(run, 3200);
          });
        }, 650);
      });
    };

    schedule(run, 4600);
    return () => {
      active = false;
      timers.forEach(window.clearTimeout);
    };
  }, []);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const section = tunnelRef.current;
    if (!section) return;
    let frame = 0;
    let mouseX = 0;
    let mouseY = 0;

    const updateTunnel = () => {
      frame = 0;
      const bounds = section.getBoundingClientRect();
      const total = Math.max(1, section.offsetHeight - window.innerHeight);
      const progress = Math.min(1, Math.max(0, -bounds.top / total));
      const cards = section.querySelectorAll<HTMLElement>(".nx-home-step-card");
      const lastStep = Math.max(1, cards.length - 1);
      const position = progress * lastStep;

      cards.forEach((card, index) => {
        const offset = index - position;
        const opacity =
          offset > 0
            ? Math.min(1, Math.max(0, 1.2 - offset * 0.5))
            : Math.min(1, Math.max(0, 1 + offset * 2.4));
        const direction = index % 2 ? 1 : -1;
        card.style.transform = `translate3d(${offset * direction * 170}px, ${offset * 48}px, ${-offset * 560}px) rotateY(${offset * direction * -24 + mouseX * 12}deg) rotateX(${-mouseY * 9}deg)`;
        card.style.opacity = String(opacity);
        card.style.pointerEvents = Math.abs(offset) < 0.5 ? "auto" : "none";
      });

      const stepLabel = section.querySelector<HTMLElement>(".nx-home-tunnel-step");
      const progressBar = section.querySelector<HTMLElement>(".nx-home-tunnel-progress i");
      if (stepLabel) {
        stepLabel.textContent = `Step ${Math.min(lastStep, Math.round(position)) + 1} of ${cards.length}`;
      }
      if (progressBar) progressBar.style.width = `${progress * 100}%`;
    };

    const scheduleUpdate = () => {
      if (!frame) frame = window.requestAnimationFrame(updateTunnel);
    };
    const onPointerMove = (event: PointerEvent) => {
      mouseX = event.clientX / Math.max(1, window.innerWidth) - 0.5;
      mouseY = event.clientY / Math.max(1, window.innerHeight) - 0.5;
      scheduleUpdate();
    };
    scheduleUpdate();
    window.addEventListener("scroll", scheduleUpdate, { passive: true });
    window.addEventListener("resize", scheduleUpdate);
    window.addEventListener("pointermove", onPointerMove, { passive: true });
    return () => {
      window.removeEventListener("scroll", scheduleUpdate);
      window.removeEventListener("resize", scheduleUpdate);
      window.removeEventListener("pointermove", onPointerMove);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, []);

  useEffect(() => {
    const hero = heroRef.current;
    if (!hero) return;

    const onPointerMove = (event: PointerEvent) => {
      const rect = hero.getBoundingClientRect();
      hero.style.setProperty("--sx", `${event.clientX - rect.left}px`);
      hero.style.setProperty("--sy", `${event.clientY - rect.top}px`);
      const x = event.clientX / Math.max(1, window.innerWidth) - 0.5;
      const y = event.clientY / Math.max(1, window.innerHeight) - 0.5;
      hero.querySelectorAll<HTMLElement>(".nx-home-hud-card").forEach((card) => {
        const depth = Number(card.dataset.depth || 0);
        card.style.translate = `${-x * depth}px ${-y * depth}px`;
      });
    };
    const resetHud = () => {
      hero.querySelectorAll<HTMLElement>(".nx-home-hud-card").forEach((card) => {
        card.style.translate = "";
      });
    };

    hero.addEventListener("pointermove", onPointerMove, { passive: true });
    hero.addEventListener("pointerleave", resetHud);
    return () => {
      hero.removeEventListener("pointermove", onPointerMove);
      hero.removeEventListener("pointerleave", resetHud);
    };
  }, []);

  return (
    <div className="vw nx-home-upgraded">
      <section ref={heroRef} className="in-hero">
        <HomePageGalaxy />
        <div className="nx-home-flare" aria-hidden="true" />
        <div className="nx-home-hud" aria-hidden="true">
          <div className="nx-home-hud-card" data-depth="34">
            <strong>Page citations</strong>
            Exact references when available
          </div>
          <div className="nx-home-hud-card" data-depth="58">
            <strong>Hybrid search</strong>
            Meaning plus keywords
          </div>
        </div>
        <div className="in-c">
          <p className="k">Upload, ask and verify</p>
          <h1 aria-label={`${HERO_LINE_ONE} ${HERO_LINE_TWO}`}>
            {animatedHeadingLine(HERO_LINE_ONE, 0)}
            <br />
            {animatedHeadingLine(HERO_LINE_TWO, HERO_LINE_ONE.length, true)}
          </h1>
          <p className="sub">
            NEXUS reads your notes, reports and slides, then answers with the exact pages it used.
            Built for students and teams.
          </p>

          <div className="in-hero-actions">
            <button type="button" className="pill" onClick={() => onNavigate("dash")}>
              Open dashboard <b>&rarr;</b>
            </button>
            <button type="button" className="pill g" onClick={() => onNavigate("over")}>
              See all features
            </button>
          </div>

          <div className="nx-home-preview">
            <div className="nx-home-preview-row nx-home-preview-row-question">
              <i>Q</i>
              <span ref={previewQuestionRef} />
            </div>
            <div className="nx-home-preview-row nx-home-preview-row-answer">
              <i>A</i>
              <span ref={previewAnswerRef} />
            </div>
            <div ref={previewSourceRef} className="nx-home-preview-row-source" />
          </div>
        </div>
        <div className="cue" aria-hidden="true">
          <i />
        </div>
      </section>

      {/* Exact Ticker Strip */}
      <div className="wrap">
        <div className="tick" aria-hidden="true">
          <div>
            <span>PDF, DOCX and Markdown</span>
            <span>Hybrid search</span>
            <span>Reranked passages</span>
            <span>Page-level citations</span>
            <span>Ask in your own words</span>
            <span>PDF, DOCX and Markdown</span>
            <span>Hybrid search</span>
            <span>Reranked passages</span>
            <span>Page-level citations</span>
            <span>Ask in your own words</span>
          </div>
        </div>
      </div>

      {/* Exact Scroll-Expand Card */}
      <section ref={expandRef} className="ex" id="ex">
        <div className="exs">
          <div ref={cardRef} className="mc">
            <div className="bgm" />
            <i className="pg p1" />
            <i className="pg p2" />
            <i className="pg p3" />

            <div className="t1">
              <h2>Read less. Know more.</h2>
              <span className="sc">Scroll to explore</span>
            </div>

            <div className="t2">
              <h2>Upload. Ask. Verify.</h2>
              <p>Your documents become answers you can check.</p>
              <button type="button" className="pill" onClick={() => onNavigate("dash")}>
                Watch it work <b>&rarr;</b>
              </button>
            </div>
          </div>
        </div>
      </section>

      <section ref={tunnelRef} className="nx-home-tunnel">
        <div className="nx-home-tunnel-sticky">
          <div className="nx-home-tunnel-heading">
            <p className="k c">How NEXUS works</p>
            <h2 className="big c">Get answers with confidence</h2>
          </div>
          <div className="nx-home-grid-floor" aria-hidden="true" />
          <div className="nx-home-tunnel-cards">
          {STICKY_STEPS.map((step) => (
            <article
              key={step.k}
              className="nx-home-step-card"
              data-step={step.k + 1}
            >
              <span className="nx-home-step-icon" aria-hidden="true">
                {["⬆", "\u25EB", "⌕", "✓"][step.k]}
              </span>
              <small className={step.tagClass}>{step.tag}</small>
              <h3>{step.title}</h3>
              <p>{step.body}</p>
            </article>
          ))}
          </div>
          <div className="nx-home-tunnel-progress">
            <span className="nx-home-tunnel-step">Step 1 of 4</span>
            <div>
              <i />
            </div>
          </div>
        </div>
      </section>

      <div className="wrap">
        <div className="cta">
          <i className="nx-home-orb" aria-hidden="true" />
          <h2 className="big">When exams are near, answers should be fast.</h2>
          <p className="mu2">
            Open the dashboard and watch a question turn into a cited answer.
          </p>
          <button type="button" className="pill" onClick={() => onNavigate("dash")}>
            Open dashboard <b>&rarr;</b>
          </button>
        </div>
      </div>
    </div>
  );
};
