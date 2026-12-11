import React, { useEffect, useRef } from "react";
import * as THREE from "three";

interface NexusIntroProps {
  open: boolean;
  onFinish: () => void;
}

const DURATION = 20;

function cl(x: number): number {
  return Math.max(0, Math.min(1, x));
}

function ss(a: number, b: number, x: number): number {
  const u = cl((x - a) / (b - a));
  return u * u * (3 - 2 * u);
}

function lp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function colLerp(f: number): [number, number, number] {
  const a = f < 0.5 ? [0.22, 0.88, 1] : [0.55, 0.49, 1];
  const b = f < 0.5 ? [0.55, 0.49, 1] : [1, 0.7, 0.28];
  const u = f < 0.5 ? f * 2 : (f - 0.5) * 2;
  return [lp(a[0], b[0], u), lp(a[1], b[1], u), lp(a[2], b[2], u)];
}

function makeCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
}

export const NexusIntro: React.FC<NexusIntroProps> = ({ open, onFinish }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const grainRef = useRef<HTMLCanvasElement | null>(null);
  const introRef = useRef<HTMLDivElement | null>(null);
  const capRef = useRef<HTMLDivElement | null>(null);
  const bigRef = useRef<HTMLDivElement | null>(null);
  const flRef = useRef<HTMLDivElement | null>(null);
  const fdRef = useRef<HTMLDivElement | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);
  const pbRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open || !canvasRef.current) return;

    const canvas = canvasRef.current;
    let renderer: THREE.WebGLRenderer | null = null;

    try {
      renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setClearColor(0x000000, 1);

      const cam = new THREE.PerspectiveCamera(60, 1, 0.1, 700);
      let FIT = 1;
      const resize = () => {
        if (!renderer) return;
        const w = window.innerWidth;
        const h = Math.max(1, window.innerHeight);
        renderer.setSize(w, h, false);
        cam.aspect = w / h;
        FIT = Math.max(1, 1.78 / cam.aspect);
        cam.updateProjectionMatrix();
      };
      resize();
      window.addEventListener("resize", resize);

      const texFrom = (c: HTMLCanvasElement) => {
        const t = new THREE.CanvasTexture(c);
        t.anisotropy = 4;
        return t;
      };

      const dotCanvas = makeCanvas(64, 64);
      const dg = dotCanvas.getContext("2d")!;
      const dr = dg.createRadialGradient(32, 32, 0, 32, 32, 32);
      dr.addColorStop(0, "rgba(255,255,255,1)");
      dr.addColorStop(0.25, "rgba(255,255,255,.6)");
      dr.addColorStop(1, "rgba(255,255,255,0)");
      dg.fillStyle = dr;
      dg.fillRect(0, 0, 64, 64);
      const DOT = texFrom(dotCanvas);
      const AD = THREE.AdditiveBlending;

      const makePts = (n: number, size: number, op = 1) => {
        const g = new THREE.BufferGeometry();
        const p = new Float32Array(n * 3);
        const c = new Float32Array(n * 3);
        g.setAttribute("position", new THREE.BufferAttribute(p, 3));
        g.setAttribute("color", new THREE.BufferAttribute(c, 3));
        const m = new THREE.PointsMaterial({
          size,
          map: DOT,
          vertexColors: true,
          transparent: true,
          opacity: op,
          depthWrite: false,
          blending: AD,
          sizeAttenuation: true,
        });
        const o = new THREE.Points(g, m);
        o.frustumCulled = false;
        return { o, p, c, g, m };
      };

      const tspr = (txt: string, fs: number, color: string, sc: number, glow = 0) => {
        const c = makeCanvas(10, 10);
        const g = c.getContext("2d")!;
        const f = `700 ${fs}px "Bricolage Grotesque",Manrope,Arial,sans-serif`;
        g.font = f;
        const pad = 24;
        const w = Math.ceil(g.measureText(txt).width) + pad * 2;
        const h = fs + pad * 2;
        c.width = w;
        c.height = h;
        const g2 = c.getContext("2d")!;
        g2.font = f;
        g2.textAlign = "center";
        g2.textBaseline = "middle";
        if (glow) {
          g2.shadowColor = color;
          g2.shadowBlur = glow;
        }
        g2.fillStyle = color;
        g2.fillText(txt, w / 2, h / 2 + fs * 0.04);
        const s = new THREE.Sprite(
          new THREE.SpriteMaterial({
            map: texFrom(c),
            transparent: true,
            blending: AD,
            depthWrite: false,
          })
        );
        s.scale.set((sc * w) / h, sc, 1);
        return s;
      };

      const pageTex = (seed: number) => {
        const c = makeCanvas(256, 340);
        const g = c.getContext("2d")!;
        let y = 64;
        const hi = 5 + (seed % 4);
        g.fillStyle = "#000";
        g.fillRect(0, 0, 256, 340);
        g.strokeStyle = "rgba(56,224,255,.6)";
        g.lineWidth = 3;
        g.strokeRect(2, 2, 252, 336);
        g.fillStyle = "rgba(56,224,255,.9)";
        g.fillRect(22, 34, 90, 9);
        for (let i = 0; i < 14; i++) {
          const w = 120 + ((i * 53 + seed * 37) % 100);
          if (i === hi) {
            g.fillStyle = "#38e0ff";
            g.shadowColor = "#38e0ff";
            g.shadowBlur = 12;
          } else {
            g.fillStyle = "rgba(255,255,255,.22)";
            g.shadowBlur = 0;
          }
          g.fillRect(22, y, w, 7);
          y += 20;
        }
        return texFrom(c);
      };

      const scene = new THREE.Scene();
      scene.fog = new THREE.FogExp2(0x000000, 0.011);

      const names = ["Files", "Chunks", "Vectors", "Retrieval"];
      const cs = [0x38e0ff, 0xffb347, 0x8b7cff, 0xff5d73, 0x34d399];
      const Zs = [0, -45, -90, -135];
      const CC = cs.map((c) => new THREE.Color(c));
      const gates: Array<{ sp: THREE.Group; halo: THREE.Sprite }> = [];

      for (let i = 0; i < 4; i++) {
        const gp = new THREE.Group();
        const sp = new THREE.Group();
        gp.position.z = Zs[i];
        sp.add(
          new THREE.Mesh(
            new THREE.TorusGeometry(7, 0.24, 16, 120),
            new THREE.MeshBasicMaterial({ color: cs[i] })
          )
        );
        sp.add(
          new THREE.Mesh(
            new THREE.TorusGeometry(5.4, 0.05, 8, 96),
            new THREE.MeshBasicMaterial({ color: cs[i], transparent: true, opacity: 0.5 })
          )
        );
        const tp: number[] = [];
        for (let k = 0; k < 36; k++) {
          const a = (k / 36) * 6.2832;
          tp.push(
            Math.cos(a) * 7.7,
            Math.sin(a) * 7.7,
            0,
            Math.cos(a) * 8.6,
            Math.sin(a) * 8.6,
            0
          );
        }
        const tg = new THREE.BufferGeometry();
        tg.setAttribute("position", new THREE.BufferAttribute(new Float32Array(tp), 3));
        sp.add(
          new THREE.LineSegments(
            tg,
            new THREE.LineBasicMaterial({ color: cs[i], transparent: true, opacity: 0.7 })
          )
        );
        const halo = new THREE.Sprite(
          new THREE.SpriteMaterial({
            map: DOT,
            color: cs[i],
            transparent: true,
            opacity: 0.2,
            blending: AD,
            depthWrite: false,
          })
        );
        halo.scale.set(64, 64, 1);
        const lb = tspr(names[i], 80, "#" + cs[i].toString(16).padStart(6, "0"), 2.4, 24);
        lb.position.set(0, 10.4, 0);
        gp.add(sp, halo, lb);
        scene.add(gp);
        gates.push({ sp, halo });
      }

      // Hyperdrive streaks
      const NL = 3200;
      const lp3 = new Float32Array(NL * 6);
      const lc = new Float32Array(NL * 6);
      for (let i = 0; i < NL; i++) {
        const a1 = Math.random() * 6.283;
        const r = Math.pow(Math.random(), 0.5) * 13 + 1.5;
        const x = Math.cos(a1) * r;
        const y = Math.sin(a1) * r;
        const z = 40 - Math.random() * 250;
        const len = 3 + Math.random() * 12;
        const st = z > 0 ? 0 : z > -45 ? 1 : z > -90 ? 2 : z > -135 ? 3 : 4;
        const c = CC[st];
        lp3.set([x, y, z, x, y, z + len], i * 6);
        lc.set([c.r, c.g, c.b, c.r * 0.1, c.g * 0.1, c.b * 0.1], i * 6);
      }
      const sg = new THREE.BufferGeometry();
      sg.setAttribute("position", new THREE.BufferAttribute(lp3, 3));
      sg.setAttribute("color", new THREE.BufferAttribute(lc, 3));
      scene.add(
        new THREE.LineSegments(
          sg,
          new THREE.LineBasicMaterial({
            vertexColors: true,
            transparent: true,
            opacity: 0.9,
            blending: AD,
            depthWrite: false,
          })
        )
      );

      // Rushing stage-colored data packets
      const NP = 360;
      const pk = makePts(NP, 0.45, 1);
      const PA: number[] = [];
      const PR: number[] = [];
      for (let i = 0; i < NP; i++) {
        PA.push(Math.random() * 6.283);
        PR.push(2.2 + Math.random() * 9);
      }
      scene.add(pk.o);

      // Stage 1: tumbling documents
      const tx = [0, 1, 2, 3].map(pageTex);
      const PG = new THREE.PlaneGeometry(3, 4);
      const pages: THREE.Mesh[] = [];
      for (let i = 0; i < 14; i++) {
        const o = new THREE.Mesh(
          PG,
          new THREE.MeshBasicMaterial({
            map: tx[i % 4],
            transparent: true,
            opacity: 0.92,
            side: THREE.DoubleSide,
          })
        );
        const ang = Math.random() * 6.283;
        const rr = 3.5 + Math.random() * 5;
        o.position.set(Math.cos(ang) * rr, Math.sin(ang) * rr, 6 + Math.random() * 26);
        o.rotation.set(Math.random(), Math.random(), Math.random() * 6);
        scene.add(o);
        pages.push(o);
      }

      // Stage 2: amber chunk slabs
      const BG = new THREE.EdgesGeometry(new THREE.BoxGeometry(1.7, 0.55, 0.14));
      const BM = new THREE.LineBasicMaterial({
        color: 0xffb347,
        transparent: true,
        opacity: 0.95,
        blending: AD,
        depthWrite: false,
      });
      const chunks: THREE.LineSegments[] = [];
      for (let i = 0; i < 40; i++) {
        const b = new THREE.LineSegments(BG, BM);
        const ca = i * 2.399;
        const cr = 3.2 + (i % 5) * 1.5;
        b.position.set(Math.cos(ca) * cr, Math.sin(ca) * cr, -50 - (i % 8) * 4.2);
        b.rotation.z = ca;
        scene.add(b);
        chunks.push(b);
      }

      // Stage 3: 3D embedding cloud + nearest neighbors
      const vc = makePts(400, 0.11, 0.95);
      const vg = new THREE.Group();
      for (let i = 0; i < 400; i++) {
        const yy = 1 - ((i + 0.5) / 400) * 2;
        const rd = Math.sqrt(1 - yy * yy);
        const ph = i * 2.399;
        const rs = 2.4 + Math.random() * 1.4;
        const c4 = colLerp(i / 400);
        vc.p[i * 3] = Math.cos(ph) * rd * rs;
        vc.p[i * 3 + 1] = yy * rs;
        vc.p[i * 3 + 2] = Math.sin(ph) * rd * rs;
        vc.c[i * 3] = c4[0];
        vc.c[i * 3 + 1] = c4[1];
        vc.c[i * 3 + 2] = c4[2];
      }
      const q = new THREE.Vector3(1, 0.5, 0.8);
      const idx = Array.from({ length: 400 }, (_, i) => i);
      const dq = (n: number) =>
        Math.pow(vc.p[n * 3] - q.x, 2) +
        Math.pow(vc.p[n * 3 + 1] - q.y, 2) +
        Math.pow(vc.p[n * 3 + 2] - q.z, 2);
      idx.sort((a, b) => dq(a) - dq(b));
      const qv: number[] = [];
      const hits: THREE.Sprite[] = [];
      for (let i = 0; i < 6; i++) {
        const n = idx[i];
        const px = vc.p[n * 3];
        const py = vc.p[n * 3 + 1];
        const pz = vc.p[n * 3 + 2];
        qv.push(q.x, q.y, q.z, px, py, pz);
        const h = new THREE.Sprite(
          new THREE.SpriteMaterial({
            map: DOT,
            color: 0xff5d73,
            transparent: true,
            opacity: 0,
            blending: AD,
            depthWrite: false,
          })
        );
        h.scale.set(1, 1, 1);
        h.position.set(px, py, pz);
        vg.add(h);
        hits.push(h);
      }
      const qg = new THREE.BufferGeometry();
      qg.setAttribute("position", new THREE.BufferAttribute(new Float32Array(qv), 3));
      const qm = new THREE.LineBasicMaterial({
        color: 0xffb347,
        transparent: true,
        opacity: 0,
        blending: AD,
        depthWrite: false,
      });
      const qs = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: DOT,
          color: 0xffffff,
          transparent: true,
          blending: AD,
          depthWrite: false,
        })
      );
      qs.scale.set(1.4, 1.4, 1);
      qs.position.copy(q);
      vg.add(vc.o, new THREE.LineSegments(qg, qm), qs);
      vg.position.z = -112;
      scene.add(vg);

      // Stage 4: grounded answer card
      const ANS =
        "A table is in BCNF when every determinant is a candidate key, which removes leftover redundancy.";
      const cc2 = makeCanvas(1024, 600);
      const ct = texFrom(cc2);
      let lastChars = -1;
      const drawCard = (n: number) => {
        const g = cc2.getContext("2d")!;
        g.fillStyle = "#000";
        g.fillRect(0, 0, 1024, 600);
        g.strokeStyle = "#38e0ff";
        g.lineWidth = 4;
        g.strokeRect(6, 6, 1012, 588);
        g.fillStyle = "#8b94a0";
        g.font = "500 26px Arial";
        g.fillText("ASK NEXUS", 48, 70);
        g.fillStyle = "#fff";
        g.font = "700 46px Arial";
        g.fillText("What is BCNF normalization?", 48, 140);
        const w2 = ANS.slice(0, n).split(" ");
        let line = "";
        let y = 230;
        g.font = "400 36px Arial";
        g.fillStyle = "#dff3f8";
        w2.forEach((w) => {
          if (g.measureText(line + w).width > 930) {
            g.fillText(line, 48, y);
            y += 50;
            line = "";
          }
          line += w + " ";
        });
        g.fillText(line, 48, y);
        if (n >= ANS.length) {
          g.fillStyle = "#2b2111";
          g.strokeStyle = "#ffb347";
          g.lineWidth = 2;
          g.fillRect(48, 470, 470, 50);
          g.strokeRect(48, 470, 470, 50);
          g.fillStyle = "#ffb347";
          g.font = "500 26px Arial";
          g.fillText("DBMS-Normalization-BCNF.pdf · p.14", 66, 505);
          g.fillStyle = "#0a2a22";
          g.strokeStyle = "#34d399";
          g.fillRect(540, 470, 230, 50);
          g.strokeRect(540, 470, 230, 50);
          g.fillStyle = "#34d399";
          g.fillText("Grounded 97%", 562, 505);
        }
        ct.needsUpdate = true;
      };
      drawCard(0);
      const cardMat = new THREE.MeshBasicMaterial({ map: ct, transparent: true, opacity: 0 });
      const card = new THREE.Mesh(new THREE.PlaneGeometry(16, 9.4), cardMat);
      card.position.set(0, 0, -210);
      scene.add(card);

      const nx = tspr("NEXUS", 120, "#ffffff", 3, 30);
      nx.position.set(0, 7.6, -210);
      nx.material.opacity = 0;
      scene.add(nx);

      const caps: Array<[number, string]> = [
        [0.5, "Every document. One pipeline."],
        [2.4, "Upload"],
        [5.6, "Chunk"],
        [8.9, "Embed"],
        [12.2, "Retrieve"],
        [15.2, "Answer, with sources"],
      ];

      const T0 = performance.now();
      let raf = 0;
      let fr = 0;
      let done = false;

      const loop = (now: number) => {
        if (done || !renderer) return;
        raf = requestAnimationFrame(loop);
        const t = Math.min(DURATION, (now - T0) / 1000);

        const zEnd = -210 + 15 * FIT;
        const spd = cl(t / 17.4);
        const pr = spd * spd * (3 - 2 * spd) * 0.25 + spd * 0.75;
        const cz = lp(40, zEnd, pr) - Math.max(0, t - 17.4) * 0.4;
        let f = 0;
        for (let k = 0; k < 4; k++) {
          const d = Math.abs(cz - Zs[k]);
          f = Math.max(f, 1 - d / 10);
          gates[k].sp.rotation.z = t * (k % 2 ? 0.5 : -0.5);
          gates[k].halo.material.opacity = 0.15 + 0.9 * cl(1 - d / 22);
        }
        cam.fov = 60 + 58 * Math.max(0, f);
        cam.updateProjectionMatrix();
        const pul = Math.max(0, f - 0.3) * 0.55;
        cam.position.set(
          Math.sin(t * 7) * 0.05 * (1 + f * 9),
          Math.cos(t * 5) * 0.04 * (1 + f * 9),
          cz
        );
        cam.lookAt(0, 0, cz - 30);
        cam.rotation.z += Math.sin(t * 0.7) * 0.04;

        for (let k = 0; k < NP; k++) {
          const z = -210 + ((t * 30 + k * (250 / NP)) % 250);
          const a = PA[k] + z * 0.045;
          pk.p[k * 3] = Math.cos(a) * PR[k];
          pk.p[k * 3 + 1] = Math.sin(a) * PR[k];
          pk.p[k * 3 + 2] = z;
          const st = z > 0 ? 0 : z > -45 ? 1 : z > -90 ? 2 : z > -135 ? 3 : 4;
          const c = CC[st];
          pk.c[k * 3] = c.r;
          pk.c[k * 3 + 1] = c.g;
          pk.c[k * 3 + 2] = c.b;
        }
        pk.g.attributes.position.needsUpdate = true;
        pk.g.attributes.color.needsUpdate = true;

        pages.forEach((p, j) => {
          p.rotation.x += 0.004 + j * 0.0002;
          p.rotation.y += 0.006;
        });
        chunks.forEach((b, j) => {
          b.rotation.y = t * 0.8 + j;
          b.rotation.x = t * 0.3;
        });
        vg.rotation.y = t * 0.4;
        qm.opacity = ss(10.2, 11.5, t) * 0.9;
        hits.forEach((h, j) => {
          h.material.opacity =
            ss(10.6 + j * 0.15, 11.6 + j * 0.15, t) * (0.7 + 0.3 * Math.sin(t * 8 + j));
        });
        cardMat.opacity = ss(14, 15.5, t);
        nx.material.opacity = ss(16.5, 18, t);

        const n = Math.max(0, Math.min(ANS.length, Math.floor((t - 15.6) * 30)));
        if (n !== lastChars) {
          lastChars = n;
          drawCard(n);
        }

        renderer.render(scene, cam);

        // Update HUD overlays matching nexus-final.html
        const flash = ss(18.3, 19.1, t) * (1 - ss(19.3, 20, t));
        if (flRef.current) flRef.current.style.opacity = String(Math.min(1, flash + pul));
        if (fdRef.current) fdRef.current.style.opacity = String(ss(19.3, 19.8, t));
        if (endRef.current) endRef.current.style.opacity = String(ss(19.4, 20, t));
        if (introRef.current) introRef.current.classList.toggle("lbx", t > 0.3 && t < 18.4);
        if (pbRef.current) pbRef.current.style.width = `${(t / DURATION) * 100}%`;

        if (bigRef.current) {
          let bx = "";
          let bo = 0;
          let bs = 1;
          for (let j = 1; j < 5; j++) {
            const bu = t - caps[j][0];
            if (bu > 0 && bu < 1.4) {
              bx = caps[j][1];
              bo = ss(0, 0.12, bu) * (1 - ss(0.9, 1.4, bu));
              bs = 1 + bu * 0.14;
            }
          }
          if (bigRef.current.textContent !== bx) bigRef.current.textContent = bx;
          bigRef.current.style.opacity = String(bo);
          bigRef.current.style.transform = `translate(-50%,-50%) scale(${bs})`;
        }

        if (capRef.current) {
          let txt = "";
          for (let i = 0; i < caps.length; i++) {
            if (t >= caps[i][0] && t < caps[i][0] + 3) txt = caps[i][1];
          }
          if (txt) {
            if (capRef.current.textContent !== txt) capRef.current.textContent = txt;
            capRef.current.classList.add("on");
          } else {
            capRef.current.classList.remove("on");
          }
        }

        if (fr++ % 3 === 0 && grainRef.current) {
          const gc = grainRef.current.getContext("2d");
          if (gc) {
            const id = gc.createImageData(160, 90);
            const d = id.data;
            for (let j = 0; j < d.length; j += 4) {
              const v = Math.random() * 255;
              d[j] = v;
              d[j + 1] = v;
              d[j + 2] = v;
              d[j + 3] = 255;
            }
            gc.putImageData(id, 0, 0);
          }
        }

        if (t >= DURATION && !done) {
          done = true;
          onFinish();
        }
      };

      raf = requestAnimationFrame(loop);
      return () => {
        done = true;
        cancelAnimationFrame(raf);
        window.removeEventListener("resize", resize);
        renderer?.dispose();
      };
    } catch {
      const fallback = window.setTimeout(onFinish, 1200);
      return () => window.clearTimeout(fallback);
    }
  }, [open, onFinish]);

  if (!open) return null;

  return (
    <div id="intro" ref={introRef} aria-label="NEXUS intro">
      <canvas ref={canvasRef} id="ngl" className="absolute inset-0 block h-full w-full bg-black" />
      <div className="nbar t" />
      <div className="nbar b" />
      <div className="nvg" />
      <canvas
        ref={grainRef}
        width={160}
        height={90}
        className="pointer-events-none absolute inset-0 z-[6] h-full w-full opacity-[0.18] mix-blend-overlay"
        style={{ imageRendering: "pixelated" }}
      />
      <div id="ncap" ref={capRef} aria-live="polite" />
      <div id="nbig" ref={bigRef} />
      <div id="nfl" ref={flRef} />
      <div id="nfd" ref={fdRef} />
      <div id="nend" ref={endRef}>
        <b>NEXUS</b>
        <span>UPLOAD · ASK · VERIFY</span>
      </div>
      <button type="button" className="intro-skip" onClick={onFinish}>
        Skip intro ›
      </button>
      <div id="npb" ref={pbRef} />
    </div>
  );
};
