"use client";

import { useEffect, useRef } from "react";
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";

type CoinDef = {
  src: string;
  edge: string; // metallic edge colour
  x: number;
  y: number;
  z: number;
  r: number; // radius
  speed: number; // spin speed (rad/frame-ish), sign = direction
};

// DOLA centre/front, DBR & INV flanking at depth
const COINS: CoinDef[] = [
  { src: "/tokens/dola.png", edge: "#10b981", x: 0, y: 0, z: 0.4, r: 1.3, speed: 0.6 },
  { src: "/tokens/dbr.png", edge: "#d4af37", x: -2.35, y: 0.55, z: -1.1, r: 0.92, speed: -0.5 },
  { src: "/tokens/inv.jpeg", edge: "#3b82f6", x: 2.25, y: -0.6, z: -0.9, r: 0.86, speed: 0.72 },
];

export default function CoinsScene() {
  const mountRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;

    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let width = mount.clientWidth || 1;
    let height = mount.clientHeight || 1;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    } catch {
      // no WebGL context (e.g. headless browser) — skip the 3D scene gracefully
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
    renderer.domElement.style.display = "block";
    mount.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 100);
    camera.position.set(0, 0, 7);

    // image-based lighting for shiny metallic edges
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;

    const key = new THREE.DirectionalLight(0xffffff, 2.4);
    key.position.set(3, 4, 6);
    scene.add(key);
    const rim = new THREE.DirectionalLight(0x7af7c0, 1.4);
    rim.position.set(-4, -2, 2);
    scene.add(rim);
    scene.add(new THREE.AmbientLight(0xffffff, 0.45));

    const loader = new THREE.TextureLoader();
    const parallax = new THREE.Group();
    scene.add(parallax);

    const disposables: Array<{ dispose: () => void }> = [];
    const pivots: Array<{ pivot: THREE.Object3D; speed: number; baseY: number; phase: number }> = [];

    COINS.forEach((c, i) => {
      const tex = loader.load(c.src);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
      // the cap UVs land 90° off — rotate the texture so the logo sits upright
      tex.center.set(0.5, 0.5);
      tex.rotation = Math.PI / 2;
      disposables.push(tex);

      const faceMat = new THREE.MeshStandardMaterial({
        map: tex,
        metalness: 0.4,
        roughness: 0.32,
        envMapIntensity: 1.1,
      });
      const edgeMat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(c.edge),
        metalness: 1,
        roughness: 0.22,
        envMapIntensity: 1.3,
      });
      const geo = new THREE.CylinderGeometry(c.r, c.r, c.r * 0.16, 72);
      disposables.push(faceMat, edgeMat, geo);

      // cylinder material order: [side, top, bottom]
      const mesh = new THREE.Mesh(geo, [edgeMat, faceMat, faceMat]);
      mesh.rotation.x = Math.PI / 2; // lay the round faces toward the camera

      // pivot spins around world Y so the coin reveals face → edge → face
      const pivot = new THREE.Object3D();
      pivot.position.set(c.x, c.y, c.z);
      pivot.add(mesh);
      parallax.add(pivot);
      pivots.push({ pivot, speed: c.speed, baseY: c.y, phase: i * 1.7 });
    });

    // pointer parallax target
    const target = { x: 0, y: 0 };
    const onPointer = (e: PointerEvent) => {
      const rect = mount.getBoundingClientRect();
      target.x = (e.clientX - rect.left) / rect.width - 0.5;
      target.y = (e.clientY - rect.top) / rect.height - 0.5;
    };
    window.addEventListener("pointermove", onPointer);

    const clock = new THREE.Clock();
    let raf = 0;
    let running = true;

    const animate = () => {
      if (!running) return;
      raf = requestAnimationFrame(animate);
      const t = clock.getElapsedTime();
      for (const p of pivots) {
        if (!reduceMotion) p.pivot.rotation.y += p.speed * 0.016;
        p.pivot.position.y = p.baseY + Math.sin(t * 0.8 + p.phase) * (reduceMotion ? 0 : 0.16);
      }
      // ease the whole group toward the pointer for a subtle parallax
      parallax.rotation.y += (target.x * 0.45 - parallax.rotation.y) * 0.05;
      parallax.rotation.x += (target.y * 0.28 - parallax.rotation.x) * 0.05;
      renderer.render(scene, camera);
    };
    animate();

    const resize = () => {
      width = mount.clientWidth || 1;
      height = mount.clientHeight || 1;
      renderer.setSize(width, height);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
    };
    const ro = new ResizeObserver(resize);
    ro.observe(mount);

    // pause when the tab/section isn't visible
    const onVisibility = () => {
      if (document.hidden) {
        running = false;
        cancelAnimationFrame(raf);
      } else if (!running) {
        running = true;
        clock.getDelta();
        animate();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      running = false;
      cancelAnimationFrame(raf);
      window.removeEventListener("pointermove", onPointer);
      document.removeEventListener("visibilitychange", onVisibility);
      ro.disconnect();
      disposables.forEach((d) => d.dispose());
      envTex.dispose();
      pmrem.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === mount) mount.removeChild(renderer.domElement);
    };
  }, []);

  return <div ref={mountRef} className="h-full w-full" aria-hidden />;
}
