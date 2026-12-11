import React, { useEffect, useRef, useState } from "react";
import * as THREE from "three";

const TABS = [
  {
    id: 0,
    title: "Pipeline",
    desc: "Files flow through chunking, embedding and retrieval into one answer.",
  },
  {
    id: 1,
    title: "Search by meaning",
    desc: "Your question lands in 3D vector space and pulls in its nearest passages.",
  },
  {
    id: 2,
    title: "Cited answer",
    desc: "The reply is grounded in matched passages and shows PDF page references when available.",
  },
  {
    id: 3,
    title: "Knowledge graph",
    desc: "Documents and topics connect into a graph you can explore in 3D.",
  },
] as const;

const PIPELINE_NODE_NAMES = [
  "Document",
  "Parser",
  "Chunking",
  "Embedding",
  "Retrieval",
  "Context",
  "Model",
  "Answer",
] as const;

const PIPELINE_STAGE_DESC = [
  "Files are uploaded",
  "Text is parsed from each file",
  "Text is split into passages",
  "Passages become vectors",
  "Nearest passages are found",
  "Best passages become context",
  "The model writes the answer",
  "A cited answer comes back",
] as const;

const SCENE_COLORS = [0x38e0ff, 0xffb347, 0xff5d73, 0x34d399, 0x8b7cff];
const STAGE_HEX = [
  "#38e0ff",
  "#4aa8ff",
  "#6a90ff",
  "#8b7cff",
  "#b080d8",
  "#e0905f",
  "#ffa040",
  "#ffb347",
];

const SCENE_DURATION_SEC = 7;

interface Dashboard3DStageProps {
  docCount: number;
  chunkCount: number;
  queryCount: number;
  featuredCitationLabel?: string;
}

export const Dashboard3DStage: React.FC<Dashboard3DStageProps> = ({
  docCount,
  chunkCount,
  queryCount,
  featuredCitationLabel,
}) => {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const progressBarRef = useRef<HTMLElement | null>(null);
  const stageBannerRef = useRef<HTMLDivElement | null>(null);

  const [sceneIdx, setSceneIdx] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [webglError, setWebglError] = useState(false);

  const sceneIdxRef = useRef(0);
  const sceneTimerRef = useRef(0);
  const playingRef = useRef(true);
  const citationLabelRef = useRef(featuredCitationLabel || "Cited · p.1");

  useEffect(() => {
    citationLabelRef.current = featuredCitationLabel || "Cited · p.1";
  }, [featuredCitationLabel]);

  useEffect(() => {
    playingRef.current = playing;
  }, [playing]);

  const selectScene = (nextIdx: number) => {
    sceneIdxRef.current = nextIdx;
    sceneTimerRef.current = 0;
    setSceneIdx(nextIdx);
    if (progressBarRef.current) {
      progressBarRef.current.style.width = "0%";
    }
  };

  useEffect(() => {
    const stageEl = stageRef.current;
    const canvasEl = canvasRef.current;
    if (!stageEl || !canvasEl) return;

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let renderer: THREE.WebGLRenderer | null = null;
    const disposables: Array<{ dispose: () => void }> = [];

    try {
      const probeCanvas = document.createElement("canvas");
      const probeGl = probeCanvas.getContext("webgl2") || probeCanvas.getContext("webgl");
      const glName = probeGl ? String(probeGl.getParameter(probeGl.RENDERER) || "") : "";
      const isSoftwareGl = /SwiftShader|llvmpipe|Software|Mesa/i.test(glName);

      renderer = new THREE.WebGLRenderer({
        canvas: canvasEl,
        antialias: !isSoftwareGl,
        alpha: true,
        powerPreference: "high-performance",
      });
      renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));

      const scene = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 100);
      camera.position.set(0, 2.2, 9);

      // Soft circular glow dot texture
      const dotCanvas = document.createElement("canvas");
      dotCanvas.width = 64;
      dotCanvas.height = 64;
      const dotCtx = dotCanvas.getContext("2d");
      if (dotCtx) {
        const rg = dotCtx.createRadialGradient(32, 32, 0, 32, 32, 32);
        rg.addColorStop(0, "#ffffff");
        rg.addColorStop(0.4, "rgba(255,255,255,0.9)");
        rg.addColorStop(1, "rgba(255,255,255,0)");
        dotCtx.fillStyle = rg;
        dotCtx.fillRect(0, 0, 64, 64);
      }
      const dotTexture = new THREE.CanvasTexture(dotCanvas);
      disposables.push(dotTexture);

      // Additive ripple ring texture
      const ringCanvas = document.createElement("canvas");
      ringCanvas.width = 128;
      ringCanvas.height = 128;
      const ringCtx = ringCanvas.getContext("2d");
      if (ringCtx) {
        ringCtx.strokeStyle = "#ffffff";
        ringCtx.lineWidth = 6;
        ringCtx.shadowColor = "#ffffff";
        ringCtx.shadowBlur = 10;
        ringCtx.beginPath();
        ringCtx.arc(64, 64, 52, 0, Math.PI * 2);
        ringCtx.stroke();
      }
      const ringTexture = new THREE.CanvasTexture(ringCanvas);
      disposables.push(ringTexture);

      const makePoints = (coords: number[], size: number, color: number) => {
        const geo = new THREE.BufferGeometry();
        geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(coords), 3));
        const mat = new THREE.PointsMaterial({
          size,
          map: dotTexture,
          color,
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        });
        disposables.push(geo, mat);
        return new THREE.Points(geo, mat);
      };

      const randSphere = (radius: number): [number, number, number] => {
        const u = Math.random() * 2 - 1;
        const theta = Math.random() * Math.PI * 2;
        const s = Math.sqrt(1 - u * u);
        const q = radius * Math.cbrt(Math.random());
        return [q * s * Math.cos(theta), q * u, q * s * Math.sin(theta)];
      };

      const makeLabelSprite = (txt: string, col: string, scale: number) => {
        const c = document.createElement("canvas");
        const measureCtx = c.getContext("2d");
        const font = "700 44px Manrope, Arial, sans-serif";
        let width = 260;
        if (measureCtx) {
          measureCtx.font = font;
          width = Math.ceil(measureCtx.measureText(txt).width) + 40;
        }
        c.width = width;
        c.height = 72;
        const ctx = c.getContext("2d");
        if (ctx) {
          ctx.font = font;
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.shadowColor = col;
          ctx.shadowBlur = 14;
          ctx.fillStyle = col;
          ctx.fillText(txt, width / 2, 38);
        }
        const tex = new THREE.CanvasTexture(c);
        const mat = new THREE.SpriteMaterial({
          map: tex,
          transparent: true,
          depthWrite: false,
        });
        disposables.push(tex, mat);
        const sprite = new THREE.Sprite(mat);
        sprite.scale.set((scale * width) / 72, scale, 1);
        return sprite;
      };

      const makeRipple = (color: number) => {
        const mat = new THREE.SpriteMaterial({
          map: ringTexture,
          color,
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        });
        disposables.push(mat);
        return new THREE.Sprite(mat);
      };

      let aspectRatio = 2.4;

      // ---------- SCENE 0: 8-Stage Spline Pipeline ----------
      const pipelineGroup = new THREE.Group();
      const splinePoints: THREE.Vector3[] = [];
      const N = PIPELINE_NODE_NAMES.length;
      for (let i = 0; i < N; i++) {
        splinePoints.push(
          new THREE.Vector3((i - 3.5) * 2.1, Math.sin(i * 0.9) * 1.1, Math.cos(i * 0.9) * 1.2)
        );
      }
      const curve = new THREE.CatmullRomCurve3(splinePoints);
      const curveGeo = new THREE.BufferGeometry().setFromPoints(curve.getPoints(200));
      const curveMat = new THREE.LineBasicMaterial({
        color: 0x38e0ff,
        transparent: true,
        opacity: 0.35,
      });
      disposables.push(curveGeo, curveMat);
      pipelineGroup.add(new THREE.Line(curveGeo, curveMat));

      const nodeGeos: THREE.BufferGeometry[] = [
        new THREE.PlaneGeometry(0.9, 1.2),
        new THREE.OctahedronGeometry(0.6),
        new THREE.BoxGeometry(0.55, 0.55, 0.55),
        new THREE.IcosahedronGeometry(0.6),
        new THREE.TorusGeometry(0.5, 0.14, 10, 28),
        new THREE.CylinderGeometry(0.45, 0.45, 0.9, 16),
        new THREE.DodecahedronGeometry(0.6),
        new THREE.SphereGeometry(0.55, 18, 14),
      ];
      nodeGeos.forEach((g) => disposables.push(g));

      const stageNodes: Array<{
        mesh: THREE.Mesh;
        halo: THREE.Points;
        label: THREE.Sprite;
      }> = [];

      for (let i = 0; i < N; i++) {
        const col = new THREE.Color(STAGE_HEX[i]);
        const meshMat = new THREE.MeshBasicMaterial({
          color: col,
          wireframe: true,
          side: THREE.DoubleSide,
        });
        disposables.push(meshMat);
        const mesh = new THREE.Mesh(nodeGeos[i], meshMat);
        const halo = makePoints([0, 0, 0], 0.9, col.getHex());
        const label = makeLabelSprite(PIPELINE_NODE_NAMES[i], STAGE_HEX[i], 0.55);
        label.position.set(0, -1.15, 0);

        const holder = new THREE.Group();
        holder.position.copy(splinePoints[i]);
        holder.add(mesh, halo, label);
        pipelineGroup.add(holder);
        stageNodes.push({ mesh, halo, label });
      }

      const particleCount = 150;
      const particleGeo = new THREE.BufferGeometry();
      const particlePos = new Float32Array(particleCount * 3);
      const particleCol = new Float32Array(particleCount * 3);
      particleGeo.setAttribute("position", new THREE.BufferAttribute(particlePos, 3));
      particleGeo.setAttribute("color", new THREE.BufferAttribute(particleCol, 3));
      const particleMat = new THREE.PointsMaterial({
        size: 0.26,
        map: dotTexture,
        vertexColors: true,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      disposables.push(particleGeo, particleMat);
      const particles = new THREE.Points(particleGeo, particleMat);
      particles.frustumCulled = false;
      pipelineGroup.add(particles);

      const pipeRipple = makeRipple(0xffffff);
      pipelineGroup.add(pipeRipple);

      const tmpVec = new THREE.Vector3();
      const c1 = new THREE.Color(0x38e0ff);
      const c2 = new THREE.Color(0x8b7cff);
      const c3 = new THREE.Color(0xffb347);
      const tmpColor = new THREE.Color();
      let lastStageIdx = -1;

      const updatePipeline = (t: number) => {
        const activeIdx = Math.floor(t * 1.1) % N;
        const frac = (t * 1.1) % 1;

        for (let j = 0; j < particleCount; j++) {
          const u = (t * 0.07 + j / particleCount) % 1;
          curve.getPoint(u, tmpVec);
          particlePos[j * 3] = tmpVec.x;
          particlePos[j * 3 + 1] = tmpVec.y + Math.sin(t * 3 + j * 1.7) * 0.22;
          particlePos[j * 3 + 2] = tmpVec.z + Math.cos(t * 2.6 + j * 1.7) * 0.22;
          if (u < 0.5) tmpColor.copy(c1).lerp(c2, u * 2);
          else tmpColor.copy(c2).lerp(c3, u * 2 - 1);
          particleCol[j * 3] = tmpColor.r;
          particleCol[j * 3 + 1] = tmpColor.g;
          particleCol[j * 3 + 2] = tmpColor.b;
        }
        particleGeo.attributes.position.needsUpdate = true;
        particleGeo.attributes.color.needsUpdate = true;

        stageNodes.forEach((node, idx) => {
          const isOn = idx === activeIdx;
          node.mesh.rotation.y = t * (0.6 + idx * 0.08);
          node.mesh.rotation.x = t * 0.4;
          node.mesh.scale.setScalar(isOn ? 1.35 + Math.sin(t * 9) * 0.07 : 1);
          (node.halo.material as THREE.PointsMaterial).size = isOn ? 1.8 : 0.9;
          node.label.material.opacity = isOn ? 1 : 0.5;
        });

        pipeRipple.position.copy(splinePoints[activeIdx]);
        pipeRipple.scale.setScalar(0.8 + frac * 3.2);
        pipeRipple.material.opacity = 1 - frac;
        pipeRipple.material.color.set(STAGE_HEX[activeIdx]);

        pipelineGroup.scale.setScalar(Math.min(1, aspectRatio / 2.1));
        pipelineGroup.rotation.y = Math.sin(t * 0.25) * 0.2;

        if (activeIdx !== lastStageIdx) {
          lastStageIdx = activeIdx;
          if (stageBannerRef.current) {
            stageBannerRef.current.textContent = `${activeIdx + 1} · ${PIPELINE_NODE_NAMES[activeIdx]} — ${PIPELINE_STAGE_DESC[activeIdx]}`;
          }
        }
      };

      // ---------- SCENE 1: Semantic Vector Search ----------
      const searchGroup = new THREE.Group();
      const cloudCount = 130;
      const cloudCoords: number[] = [];
      for (let i = 0; i < cloudCount; i++) {
        const pt = randSphere(4);
        cloudCoords.push(pt[0], pt[1], pt[2]);
      }
      const cloudPoints = makePoints(cloudCoords, 0.22, 0x38e0ff);
      const queryBeacon = makePoints([0, 0, 0], 0.7, 0xffffff);
      const highlightPoints = makePoints(new Array(18).fill(0), 0.55, 0xffb347);
      const beamGeo = new THREE.BufferGeometry();
      beamGeo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(36), 3));
      const beamMat = new THREE.LineBasicMaterial({
        color: 0xffb347,
        transparent: true,
        opacity: 0.6,
      });
      disposables.push(beamGeo, beamMat);
      const beamLines = new THREE.LineSegments(beamGeo, beamMat);

      const sonarA = makeRipple(0xffffff);
      const sonarB = makeRipple(0xffffff);
      const queryLabel = makeLabelSprite("your question", "#ffffff", 0.5);
      searchGroup.add(cloudPoints, queryBeacon, highlightPoints, beamLines, sonarA, sonarB, queryLabel);

      const updateSearch = (t: number) => {
        const qx = Math.cos(t * 0.7) * 3;
        const qy = Math.sin(t * 0.9) * 1.6;
        const qz = Math.sin(t * 0.7) * 3;
        queryBeacon.position.set(qx, qy, qz);
        (queryBeacon.material as THREE.PointsMaterial).size = 0.7 + Math.abs(Math.sin(t * 3)) * 0.4;
        queryLabel.position.set(qx, qy + 0.9, qz);

        [sonarA, sonarB].forEach((r, idx) => {
          const f = (t * 0.7 + idx * 0.5) % 1;
          r.position.set(qx, qy, qz);
          r.scale.setScalar(0.5 + f * 3.5);
          r.material.opacity = 1 - f;
        });

        const posArr = cloudPoints.geometry.attributes.position.array as Float32Array;
        const dists: Array<[number, number]> = [];
        for (let i = 0; i < cloudCount; i++) {
          const dx = posArr[i * 3] - qx;
          const dy = posArr[i * 3 + 1] - qy;
          const dz = posArr[i * 3 + 2] - qz;
          dists.push([dx * dx + dy * dy + dz * dz, i]);
        }
        dists.sort((a, b) => a[0] - b[0]);

        const hitArr = highlightPoints.geometry.attributes.position.array as Float32Array;
        const lineArr = beamGeo.attributes.position.array as Float32Array;
        for (let k = 0; k < 6; k++) {
          const idx = dists[k][1];
          const hx = posArr[idx * 3];
          const hy = posArr[idx * 3 + 1];
          const hz = posArr[idx * 3 + 2];
          hitArr[k * 3] = hx;
          hitArr[k * 3 + 1] = hy;
          hitArr[k * 3 + 2] = hz;
          lineArr.set([qx, qy, qz, hx, hy, hz], k * 6);
        }
        highlightPoints.geometry.attributes.position.needsUpdate = true;
        beamGeo.attributes.position.needsUpdate = true;
        searchGroup.rotation.y = t * 0.12;
      };

      // ---------- SCENE 2: Cited Answer Document Planes ----------
      const citedGroup = new THREE.Group();
      const docPlanes: THREE.Mesh[] = [];
      for (let i = 0; i < 5; i++) {
        const planeGeo = new THREE.PlaneGeometry(3.4, 4.4);
        const planeMat = new THREE.MeshBasicMaterial({
          color: SCENE_COLORS[i],
          transparent: true,
          opacity: 0.07,
          side: THREE.DoubleSide,
        });
        const edgeGeo = new THREE.EdgesGeometry(planeGeo);
        const edgeMat = new THREE.LineBasicMaterial({ color: SCENE_COLORS[i] });
        disposables.push(planeGeo, planeMat, edgeGeo, edgeMat);

        const plane = new THREE.Mesh(planeGeo, planeMat);
        plane.add(new THREE.LineSegments(edgeGeo, edgeMat));

        for (let l = 0; l < 7; l++) {
          const lineW = 1.4 + ((i * 7 + l) % 5) * 0.3;
          const lineGeo = new THREE.PlaneGeometry(lineW, 0.08);
          const lineMat = new THREE.MeshBasicMaterial({
            color: 0xaab4d4,
            transparent: true,
            opacity: 0.45,
          });
          disposables.push(lineGeo, lineMat);
          const ln = new THREE.Mesh(lineGeo, lineMat);
          ln.position.set(-1.4 + lineW / 2, 1.7 - l * 0.5, 0.01);
          plane.add(ln);
        }
        plane.position.set((i - 2) * 1.5, 0, (i - 2) * -1.1);
        plane.rotation.y = -0.5;
        citedGroup.add(plane);
        docPlanes.push(plane);
      }

      const scanGeo = new THREE.PlaneGeometry(9, 0.06);
      const scanMat = new THREE.MeshBasicMaterial({ color: 0x38e0ff });
      disposables.push(scanGeo, scanMat);
      const scanBeam = new THREE.Mesh(scanGeo, scanMat);
      const citedBadge = makeLabelSprite(citationLabelRef.current, "#ffb347", 0.55);
      citedGroup.add(scanBeam, citedBadge);

      const updateCited = (t: number) => {
        docPlanes.forEach((plane, idx) => {
          plane.position.y = Math.sin(t * 1.2 + idx) * 0.25;
          (plane.material as THREE.MeshBasicMaterial).opacity =
            0.07 + (Math.sin(t * 1.5 - idx) > 0.7 ? 0.14 : 0);
        });
        const beamY = Math.sin(t * 1.1) * 2.1;
        scanBeam.position.y = beamY;
        citedBadge.position.set(2.8, beamY + 0.35, 0.6);
        citedGroup.rotation.y = Math.sin(t * 0.3) * 0.25;
      };

      // ---------- SCENE 3: Knowledge Graph ----------
      const graphGroup = new THREE.Group();
      const graphNodePositions: Array<[number, number, number]> = [];
      const graphAllCoords: number[] = [0, 0, 0];
      const graphEdgeCoords: number[] = [];

      for (let i = 0; i < 22; i++) {
        const p = randSphere(4.2);
        graphNodePositions.push(p);
        graphAllCoords.push(p[0], p[1], p[2]);
      }

      graphNodePositions.forEach((p, i) => {
        graphEdgeCoords.push(0, 0, 0, p[0], p[1], p[2]);
        for (let j = i + 1; j < graphNodePositions.length; j++) {
          const q = graphNodePositions[j];
          if (Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) < 2.6) {
            graphEdgeCoords.push(p[0], p[1], p[2], q[0], q[1], q[2]);
          }
        }
      });

      const graphEdgeGeo = new THREE.BufferGeometry();
      graphEdgeGeo.setAttribute(
        "position",
        new THREE.BufferAttribute(new Float32Array(graphEdgeCoords), 3)
      );
      const graphEdgeMat = new THREE.LineBasicMaterial({
        color: 0x6d7bd8,
        transparent: true,
        opacity: 0.35,
      });
      disposables.push(graphEdgeGeo, graphEdgeMat);

      const graphNodes = makePoints(graphAllCoords, 0.55, 0x8b7cff);
      const graphHub = makePoints([0, 0, 0], 1.4, 0xffb347);
      const graphPulses = makePoints(new Array(36).fill(0), 0.42, 0xffffff);
      const graphHubLabel = makeLabelSprite("Knowledge", "#ffb347", 0.5);
      graphHubLabel.position.set(0, 0.9, 0);

      graphGroup.add(
        new THREE.LineSegments(graphEdgeGeo, graphEdgeMat),
        graphNodes,
        graphHub,
        graphPulses,
        graphHubLabel
      );

      const updateGraph = (t: number) => {
        graphGroup.rotation.y = t * 0.25;
        graphGroup.rotation.x = Math.sin(t * 0.3) * 0.3;
        graphHub.scale.setScalar(1 + Math.sin(t * 3) * 0.12);

        const nodeArr = graphNodes.geometry.attributes.position.array as Float32Array;
        const pulseArr = graphPulses.geometry.attributes.position.array as Float32Array;
        for (let j = 0; j < 12; j++) {
          const f = (t * 0.6 + j * 0.17) % 1;
          const n = 1 + ((j * 2) % 22);
          pulseArr[j * 3] = nodeArr[n * 3] * f;
          pulseArr[j * 3 + 1] = nodeArr[n * 3 + 1] * f;
          pulseArr[j * 3 + 2] = nodeArr[n * 3 + 2] * f;
        }
        graphPulses.geometry.attributes.position.needsUpdate = true;
      };

      const scenesList = [
        { group: pipelineGroup, update: updatePipeline },
        { group: searchGroup, update: updateSearch },
        { group: citedGroup, update: updateCited },
        { group: graphGroup, update: updateGraph },
      ];
      scenesList.forEach((s, idx) => {
        s.group.visible = idx === sceneIdxRef.current;
        scene.add(s.group);
      });

      const handleResize = () => {
        if (!renderer || !stageEl) return;
        const rect = stageEl.getBoundingClientRect();
        const w = Math.max(1, rect.width);
        const h = Math.max(1, rect.height);
        aspectRatio = w / h;
        renderer.setSize(w, h, false);
        camera.aspect = aspectRatio;
        camera.updateProjectionMatrix();
        camera.position.z = w < 500 ? 12 : 9;
      };
      handleResize();
      window.addEventListener("resize", handleResize);

      let mx = 0;
      let my = 0;
      const onPointerMove = (e: PointerEvent) => {
        mx = e.clientX / Math.max(1, window.innerWidth) - 0.5;
        my = e.clientY / Math.max(1, window.innerHeight) - 0.5;
      };
      window.addEventListener("pointermove", onPointerMove, { passive: true });

      let isVisible = true;
      const observer = new IntersectionObserver((entries) => {
        isVisible = entries[0]?.isIntersecting ?? true;
      });
      observer.observe(stageEl);

      let elapsed = 0;
      let lastNow = performance.now();
      let rafId = 0;
      let timerId = 0;
      let stopped = false;

      const scheduleNext = (fn: () => void) => {
        if (isSoftwareGl) {
          timerId = window.setTimeout(() => {
            rafId = requestAnimationFrame(fn);
          }, 42);
        } else {
          rafId = requestAnimationFrame(fn);
        }
      };

      const tick = () => {
        if (stopped || !renderer) return;
        const now = performance.now();
        const dt = Math.min(0.05, (now - lastNow) / 1000);
        lastNow = now;

        if (isVisible) {
          if (playingRef.current && !reducedMotion) {
            elapsed += dt;
            sceneTimerRef.current += dt;
            if (sceneTimerRef.current > SCENE_DURATION_SEC) {
              const next = (sceneIdxRef.current + 1) % scenesList.length;
              sceneIdxRef.current = next;
              sceneTimerRef.current = 0;
              setSceneIdx(next);
            }
          }

          if (progressBarRef.current) {
            progressBarRef.current.style.width = `${Math.min(100, (sceneTimerRef.current / SCENE_DURATION_SEC) * 100)}%`;
          }

          const activeScene = sceneIdxRef.current;
          scenesList.forEach((s, idx) => {
            s.group.visible = idx === activeScene;
          });
          scenesList[activeScene].update(elapsed);

          camera.position.x += (mx * 3 - camera.position.x) * 0.05;
          camera.position.y += (2.2 - my * 3 - camera.position.y) * 0.05;
          camera.lookAt(0, 0, 0);
          renderer.render(scene, camera);
        }

        scheduleNext(tick);
      };

      tick();

      return () => {
        stopped = true;
        cancelAnimationFrame(rafId);
        window.clearTimeout(timerId);
        observer.disconnect();
        window.removeEventListener("resize", handleResize);
        window.removeEventListener("pointermove", onPointerMove);
        disposables.forEach((d) => d.dispose());
        renderer?.dispose();
      };
    } catch {
      setWebglError(true);
      return undefined;
    }
  }, []);

  const currentTab = TABS[sceneIdx];

  return (
    <section className="nx-card pl-glow nx-stage-card rv in" data-notilt="1">
      <div className="nx-stage-seg">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => selectScene(t.id)}
            className={`nx-chip ${sceneIdx === t.id ? "on" : ""}`}
          >
            {t.title}
          </button>
        ))}
      </div>

      <div ref={stageRef} className="nx-stage-box">
        {webglError ? (
          <p className="p-5 text-sm text-[#8b94a0]">3D engine could not load.</p>
        ) : (
          <canvas ref={canvasRef} />
        )}

        <div className="nx-stage-tag">
          <i />
          <span>
            LIVE · 3D
            {docCount > 0 || queryCount > 0
              ? ` · ${docCount} docs · ${chunkCount} vectors`
              : ""}
          </span>
        </div>

        <div
          ref={stageBannerRef}
          className="nx-stage-stg"
          style={{ opacity: sceneIdx === 0 ? 1 : 0 }}
        >
          1 · Document — Files are uploaded
        </div>

        <div className="nx-stage-ctl">
          <button
            type="button"
            className="nx-stage-pp"
            onClick={() => setPlaying((p) => !p)}
            aria-label={playing ? "Pause" : "Play"}
          >
            {playing ? "❚❚" : "▶"}
          </button>
          <div className="nx-stage-pr">
            <i ref={progressBarRef} />
          </div>
        </div>
      </div>

      <div className="nx-stage-cap">
        <b>{currentTab.title}</b>
        <span>{currentTab.desc}</span>
      </div>
    </section>
  );
};
