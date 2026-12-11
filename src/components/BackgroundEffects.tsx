import React, { useEffect, useRef } from "react";

export const BackgroundEffects: React.FC = () => {
  const bgRef = useRef<HTMLCanvasElement>(null);
  const sparkRef = useRef<HTMLCanvasElement>(null);
  const curRef = useRef<HTMLDivElement>(null);
  const spRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const bg = bgRef.current;
    const spCanvas = sparkRef.current;
    if (!bg || !spCanvas) return;

    const bx = bg.getContext("2d");
    const sg = spCanvas.getContext("2d");
    if (!bx || !sg) return;

    let W = window.innerWidth;
    let H = window.innerHeight;
    let mx = 0;
    let my = 0;

    const resize = () => {
      W = bg.width = spCanvas.width = window.innerWidth;
      H = bg.height = spCanvas.height = window.innerHeight;
    };
    resize();

    const stars: Array<[number, number, number]> = Array.from({ length: 90 }, () => [
      Math.random() * 2 - 1,
      Math.random() * 2 - 1,
      Math.random(),
    ]);

    let sparks: Array<{ x: number; y: number; vx: number; vy: number; l: number; c: string }> = [];
    let sparkRaf = 0;
    let starRaf = 0;

    const drawSparks = () => {
      sg.clearRect(0, 0, W, H);
      sg.globalCompositeOperation = "lighter";
      sparks = sparks.filter((p) => {
        p.x += p.vx;
        p.y += p.vy;
        p.vy += 0.12;
        p.vx *= 0.98;
        p.l -= 0.025;
        if (p.l <= 0) return false;
        sg.globalAlpha = p.l;
        sg.fillStyle = p.c;
        sg.beginPath();
        sg.arc(p.x, p.y, 1.5 + p.l * 2.2, 0, Math.PI * 2);
        sg.fill();
        return true;
      });
      if (sparks.length > 0) {
        sparkRaf = requestAnimationFrame(drawSparks);
      } else {
        sparkRaf = 0;
        sg.clearRect(0, 0, W, H);
      }
    };

    const drawStars = () => {
      bx.fillStyle = "#000";
      bx.fillRect(0, 0, W, H);
      for (let i = 0; i < stars.length; i++) {
        const p = stars[i];
        p[2] -= 0.0012;
        if (p[2] <= 0.02) p[2] = 1;
        const s = 1 / p[2];
        bx.globalAlpha = Math.min(1, (1 - p[2]) * 1.2);
        bx.fillStyle = i % 7 ? "#8fe9ff" : "#ffb347";
        bx.beginPath();
        bx.arc(
          W / 2 + (p[0] + mx * 0.05) * s * W * 0.18,
          H / 2 + (p[1] + my * 0.05) * s * H * 0.18,
          Math.min(2.2, 0.5 + s * 0.08),
          0,
          Math.PI * 2
        );
        bx.fill();
      }
      bx.globalAlpha = 1;
      starRaf = requestAnimationFrame(drawStars);
    };

    if (!reducedMotion) {
      starRaf = requestAnimationFrame(drawStars);
    }

    const onPointerMove = (e: PointerEvent) => {
      mx = e.clientX / Math.max(1, W) - 0.5;
      my = e.clientY / Math.max(1, H) - 0.5;
      if (curRef.current && e.pointerType === "mouse") {
        curRef.current.style.opacity = "1";
        curRef.current.style.transform = `translate(${e.clientX}px, ${e.clientY}px)`;
      }
      const rig = document.getElementById("rig");
      if (rig) {
        rig.style.setProperty("--ry", `${-28 + mx * 40}deg`);
        rig.style.setProperty("--rx", `${-14 - my * 30}deg`);
      }
      const card = (e.target as HTMLElement | null)?.closest?.(".nx-card") as HTMLElement | null;
      if (card && !card.dataset.notilt) {
        const r = card.getBoundingClientRect();
        const x = (e.clientX - r.left) / r.width;
        const y = (e.clientY - r.top) / r.height;
        card.style.setProperty("--mx", `${x * 100}%`);
        card.style.setProperty("--my", `${y * 100}%`);
        if (!reducedMotion) {
          card.style.setProperty("--ry", `${(x - 0.5) * 7}deg`);
          card.style.setProperty("--rx", `${(0.5 - y) * 7}deg`);
        }
      }
    };

    const onPointerOut = (e: PointerEvent) => {
      const card = (e.target as HTMLElement | null)?.closest?.(".nx-card") as HTMLElement | null;
      if (card) {
        card.style.setProperty("--rx", "0deg");
        card.style.setProperty("--ry", "0deg");
      }
    };

    const onPointerDown = (e: PointerEvent) => {
      if (reducedMotion) return;
      for (let i = 0; i < 16; i++) {
        const a = Math.random() * Math.PI * 2;
        const v = 1.8 + Math.random() * 4.2;
        sparks.push({
          x: e.clientX,
          y: e.clientY,
          vx: Math.cos(a) * v,
          vy: Math.sin(a) * v - 1.5,
          l: 1,
          c: i % 4 ? "#38e0ff" : "#ffb347",
        });
      }
      if (!sparkRaf) sparkRaf = requestAnimationFrame(drawSparks);
    };

    const onScroll = () => {
      if (!spRef.current) return;
      const h = document.documentElement.scrollHeight - window.innerHeight;
      spRef.current.style.width = `${h > 0 ? (window.scrollY / h) * 100 : 0}%`;
    };

    window.addEventListener("resize", resize);
    window.addEventListener("pointermove", onPointerMove);
    document.addEventListener("pointerout", onPointerOut);
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("scroll", onScroll, { passive: true });

    return () => {
      cancelAnimationFrame(starRaf);
      cancelAnimationFrame(sparkRaf);
      window.removeEventListener("resize", resize);
      window.removeEventListener("pointermove", onPointerMove);
      document.removeEventListener("pointerout", onPointerOut);
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("scroll", onScroll);
    };
  }, []);

  return (
    <>
      <canvas id="bg" ref={bgRef} aria-hidden="true" />
      <div className="aur" aria-hidden="true">
        <i />
        <i />
        <i />
      </div>
      <div id="cur" ref={curRef} aria-hidden="true" />
      <div id="sp" ref={spRef} />
      <canvas id="nxsp" ref={sparkRef} aria-hidden="true" />
    </>
  );
};
