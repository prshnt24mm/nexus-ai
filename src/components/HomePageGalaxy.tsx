import { useEffect, useRef } from "react";
import * as THREE from "three";

function makeDocumentTexture(index: number): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 170;
  const context = canvas.getContext("2d");
  if (!context) {
    throw new Error("Could not create the home-page document texture.");
  }

  context.fillStyle = "#061219";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.strokeStyle = "rgba(56,224,255,.9)";
  context.lineWidth = 3;
  context.strokeRect(2, 2, canvas.width - 4, canvas.height - 4);
  context.fillStyle = "#38e0ff";
  context.fillRect(12, 14, 50, 6);
  context.fillStyle = "rgba(255,255,255,.28)";
  for (let y = 34; y < 150; y += 11) {
    context.fillRect(12, y, (index + y) % 3 ? 104 : 70, 4);
  }
  context.fillStyle = "rgba(255,179,71,.9)";
  context.fillRect(12, 56 + index * 22, 80, 5);
  return new THREE.CanvasTexture(canvas);
}

function makeGlowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 128;
  const context = canvas.getContext("2d");
  if (!context) {
    throw new Error("Could not create the home-page glow texture.");
  }

  const gradient = context.createRadialGradient(64, 64, 0, 64, 64, 64);
  gradient.addColorStop(0, "rgba(255,200,120,.95)");
  gradient.addColorStop(0.25, "rgba(255,150,60,.35)");
  gradient.addColorStop(0.6, "rgba(56,224,255,.1)");
  gradient.addColorStop(1, "rgba(0,0,0,0)");
  context.fillStyle = gradient;
  context.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(canvas);
}

export function HomePageGalaxy() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      return;
    }

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        canvas,
        antialias: true,
        alpha: true,
      });
    } catch {
      return;
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
    renderer.setClearColor(0x000000, 0);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(55, 1, 0.1, 100);
    const galaxy = new THREE.Group();
    scene.add(galaxy);

    const pointCount = window.innerWidth < 700 ? 4500 : 11000;
    const positions = new Float32Array(pointCount * 3);
    const colors = new Float32Array(pointCount * 3);
    const cyan = new THREE.Color("#38e0ff");
    const violet = new THREE.Color("#8b7cff");
    const amber = new THREE.Color("#ffb347");
    const pointColor = new THREE.Color();

    for (let i = 0; i < pointCount; i += 1) {
      const radius = Math.pow(Math.random(), 1.5) * 15 + 0.9;
      const angle = radius * 0.55 + (i % 3) * 2.094;
      const spread = 0.25 + radius * 0.05;
      const colorProgress = radius / 16;
      positions[i * 3] = Math.cos(angle) * radius + (Math.random() - 0.5) * spread;
      positions[i * 3 + 1] = (Math.random() - 0.5) * spread * 0.7;
      positions[i * 3 + 2] = Math.sin(angle) * radius + (Math.random() - 0.5) * spread;
      if (colorProgress < 0.5) {
        pointColor.copy(cyan).lerp(violet, colorProgress * 2);
      } else {
        pointColor.copy(violet).lerp(amber, (colorProgress - 0.5) * 2);
      }
      colors[i * 3] = pointColor.r;
      colors[i * 3 + 1] = pointColor.g;
      colors[i * 3 + 2] = pointColor.b;
    }

    const pointGeometry = new THREE.BufferGeometry();
    pointGeometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    pointGeometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    const uniforms = {
      uTime: { value: 0 },
      uMouse: { value: new THREE.Vector3(99, 99, 99) },
      uPulse: { value: 0 },
      uPixelRatio: { value: renderer.getPixelRatio() },
    };
    const points = new THREE.Points(
      pointGeometry,
      new THREE.ShaderMaterial({
        uniforms,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        vertexShader: `
          attribute vec3 color;
          varying vec3 vColor;
          varying float vTwinkle;
          uniform float uTime;
          uniform float uPulse;
          uniform float uPixelRatio;
          uniform vec3 uMouse;
          void main() {
            vColor = color;
            vec4 worldPosition = modelMatrix * vec4(position, 1.0);
            vec3 delta = worldPosition.xyz - uMouse;
            float mouseForce = exp(-dot(delta, delta) * 0.22);
            worldPosition.xyz += normalize(delta + vec3(0.001)) * mouseForce * 2.2;
            worldPosition.xyz += normalize(worldPosition.xyz + vec3(0.001)) * uPulse * 1.5
              * (1.0 - 1.0 / (1.0 + length(worldPosition.xyz) * 0.2));
            float seed = fract(sin(dot(position, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
            vTwinkle = 0.65 + 0.35 * sin(uTime * 2.5 + seed * 40.0);
            vec4 viewPosition = viewMatrix * worldPosition;
            gl_PointSize = (30.0 * vTwinkle + mouseForce * 44.0) * uPixelRatio / -viewPosition.z;
            gl_Position = projectionMatrix * viewPosition;
          }
        `,
        fragmentShader: `
          varying vec3 vColor;
          varying float vTwinkle;
          void main() {
            float radius = length(gl_PointCoord - 0.5) * 2.0;
            if (radius > 1.0) discard;
            float alpha = pow(1.0 - radius, 2.2);
            gl_FragColor = vec4(vColor * (1.0 + alpha), alpha * 0.9 * vTwinkle);
          }
        `,
      })
    );
    points.frustumCulled = false;
    points.rotation.x = 0.38;
    galaxy.add(points);

    const core = new THREE.Mesh(
      new THREE.IcosahedronGeometry(1, 1),
      new THREE.MeshBasicMaterial({
        color: 0xffb347,
        wireframe: true,
        transparent: true,
        opacity: 0.85,
      })
    );
    const innerCore = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.55, 0),
      new THREE.MeshBasicMaterial({ color: 0x38e0ff, wireframe: true })
    );
    const glowTexture = makeGlowTexture();
    const glow = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: glowTexture,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    glow.scale.setScalar(6);
    galaxy.add(core, innerCore, glow);

    const documentTextures = [0, 1, 2].map(makeDocumentTexture);
    const documents: THREE.Mesh[] = [];
    for (let i = 0; i < 18; i += 1) {
      const document = new THREE.Mesh(
        new THREE.PlaneGeometry(1.05, 1.4),
        new THREE.MeshBasicMaterial({
          map: documentTextures[i % documentTextures.length],
          transparent: true,
          opacity: 0.92,
          side: THREE.DoubleSide,
        })
      );
      document.userData = {
        radius: 3.2 + (i % 3) * 1.15,
        angle: (i / 18) * Math.PI * 2,
        speed: 0.16 - (i % 3) * 0.035,
        y: (Math.random() - 0.5) * 2.2,
        phase: Math.random() * Math.PI * 2,
      };
      galaxy.add(document);
      documents.push(document);
    }

    const rings = [
      [3.3, 0x38e0ff],
      [4.5, 0x8b7cff],
      [5.9, 0xffb347],
    ].map(([radius, color], index) => {
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(radius, 0.012, 8, 200),
        new THREE.MeshBasicMaterial({
          color,
          transparent: true,
          opacity: 0.55,
          blending: THREE.AdditiveBlending,
        })
      );
      ring.rotation.x = 1.2 + index * 0.25;
      ring.rotation.y = index * 0.5;
      galaxy.add(ring);
      return ring;
    });
    const shockwaveMaterials: THREE.MeshBasicMaterial[] = [];
    const shockwaves = [0, 1, 2].map((index) => {
      const material = new THREE.MeshBasicMaterial({
        color: index === 1 ? 0xffb347 : 0x38e0ff,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(1, 0.035, 8, 160),
        material
      );
      ring.rotation.x = 1.35;
      galaxy.add(ring);
      shockwaveMaterials.push(material);
      return ring;
    });

    const connectionPositions = new Float32Array(documents.length * 6);
    const connectionGeometry = new THREE.BufferGeometry();
    connectionGeometry.setAttribute(
      "position",
      new THREE.BufferAttribute(connectionPositions, 3)
    );
    const connections = new THREE.LineSegments(
      connectionGeometry,
      new THREE.LineBasicMaterial({
        color: 0x38e0ff,
        transparent: true,
        opacity: 0.3,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    connections.frustumCulled = false;
    galaxy.add(connections);

    const streakCount = 300;
    const streakX = new Float32Array(streakCount);
    const streakY = new Float32Array(streakCount);
    const streakZ = new Float32Array(streakCount);
    const streakPositions = new Float32Array(streakCount * 6);
    for (let i = 0; i < streakCount; i += 1) {
      const angle = Math.random() * Math.PI * 2;
      const radius = 1 + Math.random() * 9;
      streakX[i] = Math.cos(angle) * radius;
      streakY[i] = Math.sin(angle) * radius;
      streakZ[i] = -Math.random() * 90;
    }
    const streakGeometry = new THREE.BufferGeometry();
    streakGeometry.setAttribute(
      "position",
      new THREE.BufferAttribute(streakPositions, 3)
    );
    const streakMaterial = new THREE.LineBasicMaterial({
      color: 0xaef0ff,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const streaks = new THREE.LineSegments(streakGeometry, streakMaterial);
    streaks.frustumCulled = false;

    scene.add(camera);
    camera.add(streaks);
    camera.position.set(0, 0, 16);
    camera.lookAt(0, 0, 0);

    let frameId = 0;
    let pointerX = 0;
    let pointerY = 0;
    let pointerMoved = false;
    let cameraPointerX = 0;
    let cameraPointerY = 0;
    let pulse = 0;
    let scrollProgress = 0;
    let targetScrollProgress = 0;
    let previousScrollY = window.scrollY;
    let startTime = performance.now();
    let disposed = false;
    const mouseWorld = new THREE.Vector3();

    const resize = () => {
      if (disposed) return;
      renderer.setSize(window.innerWidth, window.innerHeight, false);
      camera.aspect = window.innerWidth / Math.max(1, window.innerHeight);
      camera.updateProjectionMatrix();
      uniforms.uPixelRatio.value = renderer.getPixelRatio();
    };
    const onPointerMove = (event: PointerEvent) => {
      pointerX = event.clientX / Math.max(1, window.innerWidth) - 0.5;
      pointerY = event.clientY / Math.max(1, window.innerHeight) - 0.5;
      pointerMoved = true;
    };
    const onPointerDown = (event: PointerEvent) => {
      if (
        event.target instanceof Element &&
        event.target.closest("button, .nx-home-hud-card")
      ) {
        return;
      }
      pulse = 1;
    };
    const onScroll = () => {
      targetScrollProgress = Math.min(
        1,
        window.scrollY /
          Math.max(1, document.documentElement.scrollHeight - window.innerHeight)
      );
    };
    resize();
    onScroll();
    window.addEventListener("resize", resize);
    window.addEventListener("pointermove", onPointerMove, { passive: true });
    window.addEventListener("pointerdown", onPointerDown, { passive: true });
    window.addEventListener("scroll", onScroll, { passive: true });

    const animate = (now: number) => {
      if (disposed) return;
      frameId = window.requestAnimationFrame(animate);
      if (document.hidden) return;

      const time = (now - startTime) / 1000;
      const scrollY = window.scrollY;
      const scrollVelocity = Math.abs(scrollY - previousScrollY);
      previousScrollY = scrollY;
      scrollProgress += (targetScrollProgress - scrollProgress) * 0.08;
      pulse *= 0.94;
      const wideLayout = window.innerWidth / Math.max(1, window.innerHeight) > 1.1;
      const heroProgress = Math.max(
        0,
        1 - scrollY / Math.max(1, window.innerHeight * 0.9)
      );
      const entrance = Math.min(1, Math.max(0, (time - 0.3) / 3.4));
      const easedEntrance = 1 - Math.pow(1 - entrance, 4);
      const documentEntrance = Math.min(1, Math.max(0, (time - 1.2) / 2.8));
      const easedDocuments = 1 - Math.pow(1 - documentEntrance, 3);

      galaxy.position.x += ((wideLayout ? 3.4 * heroProgress : 0) - galaxy.position.x) * 0.06;
      galaxy.position.y += ((wideLayout ? 0 : 1.8 * heroProgress) - galaxy.position.y) * 0.06;
      points.scale.setScalar(easedEntrance);
      points.rotation.y = time * (0.05 + pulse * 0.6) + scrollProgress * 2.5 + (1 - easedEntrance) * 4;
      core.rotation.x = time * 0.4;
      core.rotation.y = time * 0.6;
      innerCore.rotation.x = -time * 0.7;
      innerCore.rotation.z = time * 0.5;
      core.scale.setScalar(1 + Math.sin(time * 2) * 0.04 + pulse * 0.6);
      glow.scale.setScalar(6 + pulse * 5 + Math.sin(time * 2) * 0.4);
      rings.forEach((ring, index) => {
        const scaleIn = Math.min(1, Math.max(0, (time - 0.3 - index * 0.4) / 2.6));
        ring.scale.setScalar(0.01 + scaleIn);
        ring.rotation.z = time * (0.12 + index * 0.06) * (index % 2 ? -1 : 1);
      });
      shockwaves.forEach((ring, index) => {
        const progress = Math.min(
          1,
          Math.max(0, (time - 0.3 - index * 0.4) / 2.6)
        );
        ring.scale.setScalar(0.1 + progress * 30);
        shockwaveMaterials[index].opacity =
          progress > 0 && progress < 1 ? (1 - progress) * 0.85 : 0;
      });

      documents.forEach((item, index) => {
        const data = item.userData as {
          radius: number;
          angle: number;
          speed: number;
          y: number;
          phase: number;
        };
        const angle = data.angle + time * data.speed;
        item.position.set(
          Math.cos(angle) * data.radius * easedDocuments,
          data.y * easedDocuments + Math.sin(time * 0.8 + data.phase) * 0.25,
          Math.sin(angle) * data.radius * easedDocuments
        );
        item.lookAt(0, 0, 0);
        connectionPositions[index * 6 + 3] = item.position.x;
        connectionPositions[index * 6 + 4] = item.position.y;
        connectionPositions[index * 6 + 5] = item.position.z;
      });
      connectionGeometry.attributes.position.needsUpdate = true;

      const streakStrength = 1 - Math.min(1, Math.max(0, (time - 0.2) / 2.6));
      streaks.visible = streakStrength > 0.01;
      streakMaterial.opacity = Math.min(1, streakStrength * 1.3);
      const streakLength = 0.4 + streakStrength * 9;
      const streakSpeed = 0.4 + streakStrength * 3.2;
      for (let i = 0; i < streakCount; i += 1) {
        streakZ[i] += streakSpeed;
        if (streakZ[i] > 2) streakZ[i] = -90;
        const offset = i * 6;
        streakPositions[offset] = streakX[i];
        streakPositions[offset + 1] = streakY[i];
        streakPositions[offset + 2] = streakZ[i];
        streakPositions[offset + 3] = streakX[i];
        streakPositions[offset + 4] = streakY[i];
        streakPositions[offset + 5] = streakZ[i] - streakLength;
      }
      streakGeometry.attributes.position.needsUpdate = true;

      if (pointerMoved) {
        mouseWorld.set(pointerX * 2, -pointerY * 2, 0.5).unproject(camera);
        mouseWorld.sub(camera.position).normalize();
        if (Math.abs(mouseWorld.z) > 0.001) {
          uniforms.uMouse.value.copy(camera.position).addScaledVector(
            mouseWorld,
            -camera.position.z / mouseWorld.z
          );
        }
      }
      uniforms.uTime.value = time;
      uniforms.uPulse.value = pulse;

      const cameraEntrance = Math.min(1, time / 4.2);
      const easedCameraEntrance = 1 - Math.pow(1 - cameraEntrance, 3);
      const cameraAngle = (1 - easedCameraEntrance) * 1.5;
      const cameraDistance = 9 + (1 - easedCameraEntrance) * 7 - scrollProgress * 4.5;
      cameraPointerX += (pointerX * 2.4 - cameraPointerX) * 0.05;
      cameraPointerY += (-pointerY * 1.6 + 0.6 - cameraPointerY) * 0.05;
      camera.position.set(
        Math.sin(cameraAngle) * cameraDistance + cameraPointerX,
        cameraPointerY + (1 - easedCameraEntrance) * 2.5,
        cameraDistance
      );
      camera.lookAt(0, 0, 0);
      const targetFov =
        55 + streakStrength * 50 + Math.min(18, scrollVelocity * 0.25) + pulse * 16;
      camera.fov += (targetFov - camera.fov) * 0.1;
      camera.updateProjectionMatrix();
      canvas.style.opacity = String(Math.max(0.3, 1 - (scrollY / window.innerHeight) * 0.5));
      renderer.render(scene, camera);
    };

    frameId = window.requestAnimationFrame(animate);

    return () => {
      disposed = true;
      window.cancelAnimationFrame(frameId);
      window.removeEventListener("resize", resize);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("scroll", onScroll);
      scene.traverse((object) => {
        if (object instanceof THREE.Mesh || object instanceof THREE.Points || object instanceof THREE.LineSegments) {
          object.geometry.dispose();
          const materials = Array.isArray(object.material) ? object.material : [object.material];
          materials.forEach((material) => material.dispose());
        } else if (object instanceof THREE.Sprite) {
          object.material.dispose();
        }
      });
      documentTextures.forEach((texture) => texture.dispose());
      glowTexture.dispose();
      renderer.dispose();
    };
  }, []);

  return <canvas ref={canvasRef} className="nx-home-galaxy" aria-hidden="true" />;
}
