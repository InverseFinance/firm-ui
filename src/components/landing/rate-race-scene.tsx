"use client";

import { useEffect, useRef } from "react";
import * as THREE from "three";

const N = 160; // samples across the width (wider window → slower, smoother scroll)
const X_MIN = -4.0;
const X_MAX = 3.2; // head pins here; right gap leaves room for the labels + arrow
const Y_LO = -1.35;
const Y_HI = 1.55;
const FZ = -0.75; // fixed line depth
const VZ = 0.75; // variable line depth (separated so they never overlap)
const TUBE_RADIUS = 0.08;

const COL_FIXED = 0x10b981;
// severity colours for the variable line: 😎 → 😟 → 😨 → 💀
const VAR_COLORS = [0x34d399, 0xf59e0b, 0xf97316, 0xef4444];
const EMOJI = ["😎", "😟", "😨", "💀"];

function severity(abovePct: number): number {
  if (abovePct >= 75) return 3;
  if (abovePct >= 50) return 2;
  if (abovePct >= 25) return 1;
  return 0;
}

export default function RateRaceScene({ fixedPct }: { fixedPct: number }) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const fixedLabelRef = useRef<HTMLDivElement>(null);
  const varLabelRef = useRef<HTMLDivElement>(null);
  const fixedRef = useRef(fixedPct || 4.15);
  fixedRef.current = fixedPct || 4.15;

  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    let width = wrap.clientWidth || 1;
    let height = wrap.clientHeight || 1;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    } catch {
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.domElement.style.cssText = "position:absolute;inset:0;display:block";
    wrap.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 100);
    camera.position.set(0, 0.5, 9);
    camera.lookAt(0, 0, 0);

    // pitch only (no yaw): a yaw tilts the time axis into depth and makes the flat
    // fixed line look like it is rising. Pitch rotates around the time axis, so
    // horizontal lines stay horizontal while the depth separation still reads as 3D.
    const group = new THREE.Group();
    group.rotation.y = 0;
    group.rotation.x = -0.26;
    scene.add(group);

    // lights so the cubic bars shade nicely
    scene.add(new THREE.AmbientLight(0xffffff, 0.55));
    const key = new THREE.DirectionalLight(0xffffff, 1.8);
    key.position.set(2, 5, 6);
    scene.add(key);
    const rim = new THREE.DirectionalLight(0x86f7c4, 0.9);
    rim.position.set(-4, 1, 3);
    scene.add(rim);

    // faint floor grid for depth
    const grid = new THREE.GridHelper(14, 28, 0x2f6f57, 0x244234);
    grid.position.y = Y_LO - 0.35;
    const gm = grid.material as THREE.Material;
    gm.opacity = 0.12;
    gm.transparent = true;
    group.add(grid);

    const fixedMat = new THREE.MeshStandardMaterial({
      color: COL_FIXED,
      emissive: new THREE.Color(COL_FIXED),
      emissiveIntensity: 0.35,
      metalness: 0.2,
      roughness: 0.4,
    });
    const varMat = new THREE.MeshStandardMaterial({
      color: VAR_COLORS[0],
      emissive: new THREE.Color(VAR_COLORS[0]),
      emissiveIntensity: 0.35,
      metalness: 0.2,
      roughness: 0.4,
    });

    // tube meshes (geometry rebuilt each frame) + cone arrowheads
    const fixedTube = new THREE.Mesh(undefined, fixedMat);
    const varTube = new THREE.Mesh(undefined, varMat);
    fixedTube.position.z = FZ;
    varTube.position.z = VZ;
    group.add(fixedTube, varTube);

    const arrowGeo = new THREE.ConeGeometry(0.2, 0.5, 4); // 4-sided pyramid to match the cubic bars
    const fixedArrow = new THREE.Mesh(arrowGeo, fixedMat);
    const varArrow = new THREE.Mesh(arrowGeo, varMat);
    group.add(fixedArrow, varArrow);

    const fixedVals: number[] = [];
    const varVals: number[] = [];
    let varValue = fixedRef.current * 1.1;

    // smooth, time-based variable rate: a new target is chosen ~once per second and
    // the value eases toward it. A spike ramps up over SPIKE_LEG seconds, then back
    // down over the same time and distance → same speed up and down.
    let segFrom = varValue;
    let segTo = varValue;
    let segStart = 0;
    let segDur = 1;
    let segLinear = false;
    let pendingDown: { to: number; dur: number } | null = null;
    const SPIKE_LEG = 1.7;
    const smoothstep = (p: number) => p * p * (3 - 2 * p);
    const rnd = (a: number, b: number) => a + Math.random() * (b - a);

    const yAt = (val: number) => {
      const f = fixedRef.current;
      const min = f * 0.85;
      const max = f * 2.5;
      const t = Math.max(0, Math.min(1, (val - min) / (max - min)));
      return Y_LO + t * (Y_HI - Y_LO);
    };
    const xAt = (i: number) => X_MIN + (i / (N - 1)) * (X_MAX - X_MIN);

    const sampleVariable = (t: number) => {
      const f = fixedRef.current;
      let p = segDur > 0 ? (t - segStart) / segDur : 1;
      if (p >= 1) {
        segFrom = segTo;
        segStart = t;
        if (pendingDown) {
          // matching down leg: same duration & distance as the up leg → same speed
          segTo = pendingDown.to;
          segDur = pendingDown.dur;
          segLinear = true;
          pendingDown = null;
        } else if (Math.random() < 0.12) {
          // start a spike: ramp up, then schedule the mirror-image ramp down
          segTo = rnd(f * 1.9, f * 2.5);
          segDur = SPIKE_LEG;
          segLinear = true;
          pendingDown = { to: segFrom, dur: SPIKE_LEG };
        } else {
          // gentle wander, new target ~once per second (can dip a bit below the fixed rate)
          segTo = rnd(f * 0.88, f * 1.45);
          segDur = rnd(0.8, 1.3);
          segLinear = false;
        }
        p = 0;
      }
      const e = segLinear ? p : smoothstep(p < 0 ? 0 : p > 1 ? 1 : p);
      varValue = Math.max(f * 0.85, Math.min(f * 2.5, segFrom + (segTo - segFrom) * e));
      return varValue;
    };

    const UP = new THREE.Vector3(0, 1, 0);
    const buildTube = (vals: number[]) => {
      const pts = vals.map((v, i) => new THREE.Vector3(xAt(i), yAt(v), 0));
      const curve = new THREE.CatmullRomCurve3(pts);
      return new THREE.TubeGeometry(curve, Math.max(8, pts.length), TUBE_RADIUS, 4, false);
    };
    const placeArrow = (arrow: THREE.Mesh, vals: number[], z: number) => {
      const i = vals.length - 1;
      const head = new THREE.Vector3(xAt(i), yAt(vals[i]), z);
      const prev = new THREE.Vector3(xAt(i - 1), yAt(vals[i - 1]), z);
      const dir = head.clone().sub(prev).normalize();
      arrow.quaternion.setFromUnitVectors(UP, dir);
      arrow.position.copy(head).addScaledVector(dir, 0.28);
    };

    const toScreen = (x: number, y: number, z: number) => {
      const v = new THREE.Vector3(x, y, z);
      group.localToWorld(v);
      v.project(camera);
      return { x: (v.x * 0.5 + 0.5) * width, y: (-v.y * 0.5 + 0.5) * height };
    };

    let lastSeverity = -1;
    const updateScene = () => {
      const count = varVals.length;
      if (count < 2) return;

      fixedTube.geometry?.dispose();
      varTube.geometry?.dispose();
      fixedTube.geometry = buildTube(fixedVals);
      varTube.geometry = buildTube(varVals);

      placeArrow(fixedArrow, fixedVals, FZ);
      placeArrow(varArrow, varVals, VZ);

      const f = fixedRef.current;
      const above = (varValue / f - 1) * 100;
      const sev = severity(above);
      if (sev !== lastSeverity) {
        lastSeverity = sev;
        const col = VAR_COLORS[sev];
        varMat.color.setHex(col);
        varMat.emissive.setHex(col);
      }

      const i = count - 1;
      const fp = toScreen(xAt(i), yAt(f), FZ);
      const vp = toScreen(xAt(i), yAt(varValue), VZ);
      if (fixedLabelRef.current) {
        fixedLabelRef.current.style.left = `${fp.x}px`;
        fixedLabelRef.current.style.top = `${fp.y}px`;
        fixedLabelRef.current.textContent = `😎 ${f.toFixed(2)}%`;
      }
      if (varLabelRef.current) {
        varLabelRef.current.style.left = `${vp.x}px`;
        varLabelRef.current.style.top = `${vp.y}px`;
        varLabelRef.current.textContent = `${EMOJI[sev]} ${varValue.toFixed(2)}%`;
      }
    };

    const clock = new THREE.Clock();
    let raf = 0;
    let running = true;
    const tick = () => {
      if (!running) return;
      raf = requestAnimationFrame(tick);
      const t = clock.getElapsedTime();
      fixedVals.push(fixedRef.current);
      if (fixedVals.length > N) fixedVals.shift();
      varVals.push(sampleVariable(t));
      if (varVals.length > N) varVals.shift();
      updateScene();
      renderer.render(scene, camera);
    };

    if (reduce) {
      let tt = 0;
      for (let i = 0; i < N; i++) {
        fixedVals.push(fixedRef.current);
        varVals.push(sampleVariable(tt));
        tt += 1 / 60;
      }
      updateScene();
      renderer.render(scene, camera);
    } else {
      tick();
    }

    const resize = () => {
      width = wrap.clientWidth || 1;
      height = wrap.clientHeight || 1;
      renderer.setSize(width, height);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
    };
    const ro = new ResizeObserver(resize);
    ro.observe(wrap);

    const onVisibility = () => {
      if (document.hidden) {
        running = false;
        cancelAnimationFrame(raf);
      } else if (!running && !reduce) {
        running = true;
        tick();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      running = false;
      cancelAnimationFrame(raf);
      ro.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
      fixedTube.geometry?.dispose();
      varTube.geometry?.dispose();
      arrowGeo.dispose();
      fixedMat.dispose();
      varMat.dispose();
      (grid.geometry as THREE.BufferGeometry).dispose();
      gm.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === wrap) wrap.removeChild(renderer.domElement);
    };
  }, []);

  return (
    <div ref={wrapRef} className="relative h-full w-full">
      <div
        ref={fixedLabelRef}
        className="pointer-events-none absolute z-10 -translate-y-1/2 translate-x-3 whitespace-nowrap rounded-full border border-[#10b981]/40 bg-background/80 px-2.5 py-1 text-sm font-medium tabular-nums shadow-sm backdrop-blur"
      >
        😎
      </div>
      <div
        ref={varLabelRef}
        className="pointer-events-none absolute z-10 -translate-y-1/2 translate-x-3 whitespace-nowrap rounded-full border border-border/60 bg-background/80 px-2.5 py-1 text-sm font-medium tabular-nums shadow-sm backdrop-blur"
      >
        😎
      </div>
    </div>
  );
}
