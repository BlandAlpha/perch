import {
  BufferGeometry,
  Color,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  Scene,
  ShapeUtils,
  Vector2,
  WebGLRenderer,
} from "three";

const PI = Math.PI;
const R = 50.125;
const H = 4.5;
const N = Math.sqrt(3) / 2;
const D0 = 62.5;
const THICKNESS = 27;

const clamp = (x, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, x));

// Exact Perch-19 Working easing functions from public/perch.js
const smooth = (x) => {
  const u = clamp(x);
  return u * u * (3 - 2 * u);
};
const ease = (x) => {
  const u = clamp(x);
  return u < 0.5 ? 8 * u ** 4 : 1 - 8 * (1 - u) ** 4;
};

function profile(D) {
  const off = 35 + H - D / 2;
  const along = Math.sqrt((R - H) ** 2 - off ** 2);
  const x = N * off + along / 2;
  const y = -off / 2 + N * along;
  return { x, y };
}

// Builds split two-tone CAD geometries (caps vs beveled side wall) + analytical rim crease lines
function buildTwoTonePetal(thickness = THICKNESS) {
  const { x, y } = profile(D0);
  const a = Math.atan2(y, x);
  const loops = [];

  for (const side of [-1, 1]) {
    for (let k = 0; k <= 5; k++) {
      const t = ((side < 0 ? 5 - k : k) * PI) / 10;
      const z = side * (thickness / 2 - 3 + 3 * Math.sin(t));
      const d = 3 * (1 - Math.cos(t));
      const loop = [];

      const arc = (ox, oy, rad, u, v, n) => {
        for (let i = 0; i < n; i++) {
          const f = u + ((v - u) * i) / n;
          loop.push([ox + rad * Math.cos(f), -(oy + rad * Math.sin(f)), z]);
        }
      };

      arc(0, -D0, R - d, PI - a, 2 * PI + a, 96);
      arc(x, y - D0, H - d, a, (5 * PI) / 6, 12);
      for (let j = 0; j <= 18; j++) {
        const u = 1 - j / 9;
        const l = Math.sqrt(1 + 3 * u * u);
        const px = 6 * u + (d * 2 * N * u) / l;
        const py = -70 + 6 * N * (1 + u * u) - d / l;
        loop.push([px, -py, z]);
      }
      arc(-x, y - D0, H - d, PI / 6, PI - a, 12);
      loops.push(loop);
    }
  }

  const sidePos = [];
  const capPos = [];
  const edgePos = [];

  const pushTri = (arr, p0, p1, p2) => {
    arr.push(p0[0], p0[1], p0[2], p1[0], p1[1], p1[2], p2[0], p2[1], p2[2]);
  };

  for (let r = 0; r < loops.length - 1; r++) {
    const A = loops[r];
    const B = loops[r + 1];
    const n = A.length;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      pushTri(sidePos, A[i], A[j], B[j]);
      pushTri(sidePos, A[i], B[j], B[i]);
    }
  }

  const addCap = (ring, reverse) => {
    const contour = ring.map(([px, py]) => new Vector2(px, py));
    const tris = ShapeUtils.triangulateShape(contour, []);
    for (const [i0, i1, i2] of tris) {
      if (reverse) pushTri(capPos, ring[i0], ring[i2], ring[i1]);
      else pushTri(capPos, ring[i0], ring[i1], ring[i2]);
    }
  };
  addCap(loops[0], true);
  addCap(loops[loops.length - 1], false);

  for (const ringIdx of [0, loops.length - 1]) {
    const ring = loops[ringIdx];
    const zNudge = ringIdx === 0 ? -0.08 : 0.08;
    for (let i = 0; i < ring.length; i++) {
      const A = ring[i];
      const B = ring[(i + 1) % ring.length];
      edgePos.push(A[0], A[1], A[2] + zNudge, B[0], B[1], B[2] + zNudge);
    }
  }

  const capGeo = new BufferGeometry();
  capGeo.setAttribute("position", new Float32BufferAttribute(capPos, 3));

  const sideGeo = new BufferGeometry();
  sideGeo.setAttribute("position", new Float32BufferAttribute(sidePos, 3));

  const edgeGeo = new BufferGeometry();
  edgeGeo.setAttribute("position", new Float32BufferAttribute(edgePos, 3));

  return { capGeo, sideGeo, edgeGeo };
}

// Perch-19 Architectural Construction Field:
// - Smaller central equilateral triangle nestled well inside the center void & floating clear in +Z
// - Outer orbit rings & degree ticks pushed further outward away from the 3 discs (even at max outward travel)
function buildConstructionField(gridMat, accentMat) {
  const group = new Group();

  const backPos = [];
  const zBack = -56;

  const pushSeg = (arr, x1, y1, z1, x2, y2, z2) => {
    arr.push(x1, y1, z1, x2, y2, z2);
  };

  const addCircle = (arr, rad, z, segs = 180, dashEvery = 1) => {
    for (let i = 0; i < segs; i += dashEvery) {
      const a0 = (i / segs) * 2 * PI;
      const a1 = ((i + 1) / segs) * 2 * PI;
      pushSeg(
        arr,
        Math.cos(a0) * rad,
        Math.sin(a0) * rad,
        z,
        Math.cos(a1) * rad,
        Math.sin(a1) * rad,
        z,
      );
    }
  };

  // Discs reach ~112.6 at rest and ~137.6 at max outward travel;
  // place construction rings generously further out at R = 162 and R = 178
  const innerRingR = 162;
  const outerTickR = 178;
  addCircle(backPos, innerRingR, zBack, 180, 1);
  addCircle(backPos, outerTickR, zBack, 180, 2);

  // Precision radial degree ticks around R = 178
  for (let deg = 0; deg < 360; deg += 5) {
    const rad = (deg * PI) / 180;
    const isMajor = deg % 30 === 0;
    const r0 = outerTickR;
    const r1 = isMajor ? outerTickR + 7.5 : outerTickR + 3.4;
    pushSeg(
      backPos,
      Math.sin(rad) * r0,
      Math.cos(rad) * r0,
      zBack,
      Math.sin(rad) * r1,
      Math.cos(rad) * r1,
      zBack,
    );
  }

  // Three 120° radial axes starting outside the discs' travel envelope
  for (let i = 0; i < 3; i++) {
    const ang = (-i * 2 * PI) / 3;
    const dx = -Math.sin(ang);
    const dy = Math.cos(ang);

    pushSeg(backPos, dx * 150, dy * 150, zBack, dx * 214, dy * 214, zBack);

    const bAng = ang - PI / 3;
    const bx = -Math.sin(bAng);
    const by = Math.cos(bAng);
    pushSeg(backPos, bx * 156, by * 156, zBack, bx * 196, by * 196, zBack);
  }

  // Outer corner calibration crosses
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      const kx = sx * 190;
      const ky = sy * 190;
      pushSeg(backPos, kx - 5.5, ky, zBack, kx + 5.5, ky, zBack);
      pushSeg(backPos, kx, ky - 5.5, kx, ky + 5.5, zBack);
    }
  }

  const backGeo = new BufferGeometry();
  backGeo.setAttribute("position", new Float32BufferAttribute(backPos, 3));
  const backLines = new LineSegments(backGeo, gridMat);
  group.add(backLines);

  // Smaller central equilateral triangle (0.44x of master cutting triangle)
  // so it stays compactly suspended inside the central negative space, far from all 3 discs
  const frontPos = [];
  const zFront = 54;
  const triScale = 0.44;
  const tri = [
    [0, 70 * triScale],
    [-35 * Math.sqrt(3) * triScale, -35 * triScale],
    [35 * Math.sqrt(3) * triScale, -35 * triScale],
  ];
  for (let i = 0; i < 3; i++) {
    const A = tri[i];
    const B = tri[(i + 1) % 3];
    pushSeg(frontPos, A[0], A[1], zFront, B[0], B[1], zFront);
  }
  pushSeg(frontPos, -2.6, 0, zFront, 2.6, 0, zFront);
  pushSeg(frontPos, 0, -2.6, zFront, 0, 2.6, zFront);

  const frontGeo = new BufferGeometry();
  frontGeo.setAttribute("position", new Float32BufferAttribute(frontPos, 3));
  const frontLines = new LineSegments(frontGeo, accentMat);
  group.add(frontLines);

  return {
    group,
    backLines,
    frontLines,
    dispose() {
      backGeo.dispose();
      frontGeo.dispose();
    },
  };
}

// Exact 4-state Perch-19 Working Arm state machine (from public/perch.js),
// slowed down and scattered with wide rest intervals for a relaxed giant-scale feel:
//   a) "out"    — move outward to 15..25 and hold position
//   b) "flip"   — flip 180° around radial axis IN PLACE (no radial in/out)
//   c) "spin"   — spin 360° around disc center IN PLACE (no radial in/out)
//   d) "return" — glide back to 0 registration
class Arm {
  constructor(idx, rand = Math.random) {
    this.rand = rand;
    this.r = 0;
    this.turn = 0;
    this.spin = 0;
    this.action = null;
    this.lastTurn = false;
    this.direction = 1;
    this.from = 0;
    this.to = 0;
    this.duration = 1;
    this.u = 0;
    // Scattered initial offsets so the 3 petals act independently & unhurriedly
    this.delay = 0.7 + idx * 2.3 + rand() * 1.6;
  }

  triggerNow() {
    if (this.action) return;
    this.delay = 0;
  }

  step(dt, exit = false) {
    if (!this.action) {
      if (exit && !this.r) return;
      if (!exit && (this.delay -= dt) > 0) return;

      const turn = !exit && !this.lastTurn && this.rand() < (this.r ? 0.82 : 0.43);
      this.action = turn
        ? this.rand() < 0.36
          ? "spin"
          : "flip"
        : this.r
          ? "return"
          : "out";

      if (this.action === "spin" || this.action === "flip") {
        this.direction = this.rand() < 0.5 ? -1 : 1;
      }
      this.from = this.r;
      this.to = turn ? this.r : this.r ? 0 : 15 + this.rand() * 10;
      // Same relative rhythm as perch.js Working, slowed ~2.4x for calm large-format viewing
      this.duration =
        (this.action === "spin" ? 2.15 : turn ? 1.88 : 0.96) + this.rand() * 0.72;
      this.u = 0;
    }

    this.u = clamp(this.u + dt / this.duration);
    this.r = this.from + (this.to - this.from) * ease(this.u);

    if (this.action === "flip") {
      this.turn = this.direction * PI * smooth(this.u);
    } else if (this.action === "spin") {
      const u = this.u;
      this.spin = this.direction * 2 * PI * u ** 3 * (10 - 15 * u + 6 * u ** 2);
    }

    if (this.u >= 1) {
      this.lastTurn = this.action === "flip" || this.action === "spin";
      this.action = null;
      this.turn = 0;
      this.spin = 0;
      this.r = this.to;
      // Scattered, unhurried rest pause (1.8s – 5.2s) before choosing the next 4-state move
      this.delay = 1.8 + this.rand() * 3.4;
    }
  }
}

export function mountPerch3D(container) {
  if (!container) return null;
  const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;

  let renderer;
  try {
    renderer = new WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: "high-performance",
    });
  } catch {
    return null;
  }

  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setClearColor(0x000000, 0);
  renderer.domElement.className = "login-3d-canvas";
  renderer.domElement.setAttribute("aria-hidden", "true");
  container.replaceChildren(renderer.domElement);

  const scene = new Scene();
  const camera = new PerspectiveCamera(30, 1, 10, 2400);
  camera.position.set(0, 0, 760);

  const readVar = (name, fallback) => {
    const raw = getComputedStyle(container).getPropertyValue(name).trim();
    return raw || fallback;
  };

  const faceMat = new MeshBasicMaterial({
    color: new Color(readVar("--login-3d-face", "#ffffff")),
    side: DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1,
  });

  const sideMat = new MeshBasicMaterial({
    color: new Color(readVar("--login-3d-side", "#d6dde9")),
    side: DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1,
  });

  const edgeMat = new LineBasicMaterial({
    color: new Color(readVar("--login-3d-edge", "#bcc6d8")),
  });

  const gridMat = new LineBasicMaterial({
    color: new Color(readVar("--login-3d-grid", "#dce2ed")),
  });

  const accentMat = new LineBasicMaterial({
    color: new Color(readVar("--login-3d-accent", "#8aaae6")),
  });

  const { capGeo, sideGeo, edgeGeo } = buildTwoTonePetal(THICKNESS);

  const stageGroup = new Group();
  const BASE_PITCH = -0.11;
  const BASE_YAW = 0.16;
  scene.add(stageGroup);

  const field = buildConstructionField(gridMat, accentMat);
  stageGroup.add(field.group);

  const markGroup = new Group();
  stageGroup.add(markGroup);

  const petals = [0, 1, 2].map((idx) => {
    const angle = (-idx * 2 * PI) / 3;
    const sector = new Group();
    sector.rotation.z = angle;

    const armGroup = new Group();
    const spinner = new Group();
    spinner.position.set(0, D0, 0);

    const piece = new Group();
    piece.position.set(0, -D0, 0);
    piece.add(new Mesh(capGeo, faceMat));
    piece.add(new Mesh(sideGeo, sideMat));
    piece.add(new LineSegments(edgeGeo, edgeMat));

    spinner.add(piece);
    armGroup.add(spinner);
    sector.add(armGroup);
    markGroup.add(sector);

    return {
      idx,
      dirX: -Math.sin(angle),
      dirY: Math.cos(angle),
      armGroup,
      spinner,
      ctrl: new Arm(idx),
    };
  });

  let mode = "working";
  let time = 0;
  let rafId = 0;
  let lastNow = performance.now();

  const pointer = {
    nx: 0,
    ny: 0,
    smoothX: 0,
    smoothY: 0,
    dragging: false,
    lastClientX: 0,
    lastClientY: 0,
    dragYaw: 0,
    dragPitch: 0,
    velYaw: 0,
    velPitch: 0,
  };

  const resize = () => {
    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    const halfTan = Math.tan((camera.fov * PI) / 360);
    const fitRadius = 222;
    camera.position.z = Math.max(fitRadius / halfTan, fitRadius / (halfTan * camera.aspect));
    camera.updateProjectionMatrix();
  };

  const ro = new ResizeObserver(resize);
  ro.observe(container);
  resize();

  const syncColors = () => {
    faceMat.color.set(readVar("--login-3d-face", "#ffffff"));
    sideMat.color.set(readVar("--login-3d-side", "#d6dde9"));
    edgeMat.color.set(readVar("--login-3d-edge", "#bcc6d8"));
    gridMat.color.set(readVar("--login-3d-grid", "#dce2ed"));
    accentMat.color.set(readVar("--login-3d-accent", "#8aaae6"));
    if (reduced) renderer.render(scene, camera);
  };

  const mo = new MutationObserver(syncColors);
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  mo.observe(container, { attributes: true, attributeFilter: ["data-stage", "class"] });
  if (container.parentElement) {
    mo.observe(container.parentElement, { attributes: true, attributeFilter: ["data-stage", "class"] });
  }
  const darkMq = window.matchMedia?.("(prefers-color-scheme: dark)");
  darkMq?.addEventListener?.("change", syncColors);

  const onPointerMove = (e) => {
    const rect = container.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    pointer.nx = clamp((e.clientX - cx) / (rect.width * 0.55), -1.15, 1.15);
    pointer.ny = clamp((e.clientY - cy) / (rect.height * 0.55), -1.15, 1.15);

    if (pointer.dragging) {
      const dx = e.clientX - pointer.lastClientX;
      const dy = e.clientY - pointer.lastClientY;
      pointer.lastClientX = e.clientX;
      pointer.lastClientY = e.clientY;
      pointer.dragYaw += dx * 0.0075;
      pointer.dragPitch += dy * 0.0075;
      pointer.velYaw = dx * 0.0075;
      pointer.velPitch = dy * 0.0075;
    }
  };

  const onPointerDown = (e) => {
    if (e.button !== 0 || e.target.closest("button")) return;
    pointer.dragging = true;
    pointer.lastClientX = e.clientX;
    pointer.lastClientY = e.clientY;
    pointer.velYaw = 0;
    pointer.velPitch = 0;
    container.classList.add("is-dragging");
  };

  const onPointerUp = (e) => {
    if (!pointer.dragging) return;
    pointer.dragging = false;
    container.classList.remove("is-dragging");
    if (Math.hypot(pointer.velYaw, pointer.velPitch) < 0.014 && !reduced) {
      const rect = container.getBoundingClientRect();
      const px = (e.clientX - (rect.left + rect.width / 2)) / (rect.width * 0.5);
      const py = -((e.clientY - (rect.top + rect.height / 2)) / (rect.height * 0.5));
      let best = petals[0];
      let bestDot = -Infinity;
      for (const p of petals) {
        const dot = p.dirX * px + p.dirY * py;
        if (dot > bestDot) {
          bestDot = dot;
          best = p;
        }
      }
      best.ctrl.triggerNow();
    }
  };

  const onPointerLeave = () => {
    if (!pointer.dragging) {
      pointer.nx = 0;
      pointer.ny = 0;
    }
  };

  window.addEventListener("pointermove", onPointerMove, { passive: true });
  container.addEventListener("pointerdown", onPointerDown);
  window.addEventListener("pointerup", onPointerUp);
  container.addEventListener("pointerleave", onPointerLeave);

  const tick = (now) => {
    rafId = requestAnimationFrame(tick);
    if (document.hidden) {
      lastNow = now;
      return;
    }
    const dt = Math.min((now - lastNow) / 1000, 0.05);
    lastNow = now;
    time += dt;

    const follow = 1 - Math.exp(-3.8 * dt);
    pointer.smoothX += (pointer.nx - pointer.smoothX) * follow;
    pointer.smoothY += (pointer.ny - pointer.smoothY) * follow;

    if (!pointer.dragging) {
      pointer.dragYaw += pointer.velYaw;
      pointer.dragPitch += pointer.velPitch;
      pointer.velYaw *= Math.exp(-4.5 * dt);
      pointer.velPitch *= Math.exp(-4.5 * dt);
      const springBack = Math.exp(-1.8 * dt);
      pointer.dragYaw *= springBack;
      pointer.dragPitch *= springBack;
    }

    const ambientYaw = Math.sin(time * 0.25) * 0.05;
    const ambientPitch = Math.cos(time * 0.2) * 0.038;
    const rotY = BASE_YAW + ambientYaw + pointer.smoothX * 0.42 + pointer.dragYaw;
    const rotX = BASE_PITCH + ambientPitch + pointer.smoothY * 0.32 + pointer.dragPitch;

    markGroup.rotation.y = rotY;
    markGroup.rotation.x = rotX;
    field.backLines.rotation.y = rotY * 0.6;
    field.backLines.rotation.x = rotX * 0.6;
    field.frontLines.rotation.y = rotY * 1.15;
    field.frontLines.rotation.x = rotX * 1.15;

    for (const p of petals) {
      if (mode === "loading") {
        p.ctrl.step(dt, true);
        const wave = !p.ctrl.action && !p.ctrl.r
          ? 5.6 * Math.sin((2 * PI * time) / 2.1 + p.idx * ((2 * PI) / 3))
          : 0;
        p.armGroup.position.y = p.ctrl.r + wave;
        p.armGroup.rotation.y = p.ctrl.turn;
        p.spinner.rotation.z = p.ctrl.spin;
      } else {
        p.ctrl.step(dt, false);
        p.armGroup.position.y = p.ctrl.r;
        p.armGroup.rotation.y = p.ctrl.turn;
        p.spinner.rotation.z = p.ctrl.spin;
      }
    }

    renderer.render(scene, camera);
  };

  if (reduced) {
    markGroup.rotation.set(BASE_PITCH, BASE_YAW, 0);
    field.backLines.rotation.set(BASE_PITCH * 0.6, BASE_YAW * 0.6, 0);
    field.frontLines.rotation.set(BASE_PITCH * 1.15, BASE_YAW * 1.15, 0);
    renderer.render(scene, camera);
  } else {
    rafId = requestAnimationFrame(tick);
  }

  return {
    setMode(nextMode) {
      mode = nextMode === "loading" ? "loading" : "working";
    },
    syncColors,
    destroy() {
      cancelAnimationFrame(rafId);
      ro.disconnect();
      mo.disconnect();
      darkMq?.removeEventListener?.("change", syncColors);
      window.removeEventListener("pointermove", onPointerMove);
      container.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("pointerup", onPointerUp);
      container.removeEventListener("pointerleave", onPointerLeave);
      capGeo.dispose();
      sideGeo.dispose();
      edgeGeo.dispose();
      field.dispose();
      faceMat.dispose();
      sideMat.dispose();
      edgeMat.dispose();
      gridMat.dispose();
      accentMat.dispose();
      renderer.dispose();
    },
  };
}
