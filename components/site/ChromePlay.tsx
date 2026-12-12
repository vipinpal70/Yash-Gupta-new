"use client";

import { useEffect, useRef } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { SVGLoader } from "three/examples/jsm/loaders/SVGLoader.js";
import { RectAreaLightUniformsLib } from "three/examples/jsm/lights/RectAreaLightUniformsLib.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";
import { FXAAShader } from "three/examples/jsm/shaders/FXAAShader.js";

/*
 * GetLayers "SVG to 3D" → preset "Play" (liquid chrome, rim + fill), built to the tool's spec on three@0.158.0.
 * Adapted for a landing page: the backdrop is the section's own colour (`background`) and the container fades the
 * canvas edges out, so the mark sits in the section with no visible box; the wheel never zooms (it would hijack page
 * scroll), and touch devices don't drag-rotate (phones scroll normally).
 */

const SETTINGS = {
  depth: 60,
  bevel: 4,
  metalness: 0.94,
  roughness: 0.12,
  color: "#3d6fe0",
  lightColor: "#3d6fe0",
  glow: 0.2,
  lightPower: 0.7,
  reflection: 1,
  spin: true,
};
const SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" fill="currentColor"><path d="M22 12 L22 88 L86 50 Z"/></svg>`;

/** Palette roles derived from one colour, in linear-sRGB HSL (ColorManagement enabled). */
function palette(hex: string) {
  const hsl = { h: 0, s: 0, l: 0 };
  new THREE.Color(hex).getHSL(hsl);
  const neutral = hsl.s < 0.28;
  const sat = neutral ? 0 : THREE.MathUtils.clamp(hsl.s * 0.96, 0.18, 0.94);
  const tone = (l: number, k: number) => new THREE.Color().setHSL(hsl.h, neutral ? 0 : THREE.MathUtils.clamp(sat * k, 0, 1), l);
  return {
    core: neutral ? tone(0.08, 0.88) : tone(0.14, 0.88),
    side: neutral ? tone(0.2, 0.72) : tone(0.28, 0.72),
    emissive: tone(0.03, 0.8),
    key: tone(0.52, 0.5),
    rim: tone(0.56, 1),
    fill: tone(0.24, 0.82),
  };
}

function buildGeometry() {
  const data = new SVGLoader().parse(SVG.replace(/currentColor/g, "#ffffff"));
  const shapes: THREE.Shape[] = [];
  for (const p of data.paths) shapes.push(...SVGLoader.createShapes(p));

  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  let complexity = 0;
  let smallestHole = Infinity;
  for (const s of shapes) {
    for (const pt of s.getPoints(16)) {
      minX = Math.min(minX, pt.x); maxX = Math.max(maxX, pt.x);
      minY = Math.min(minY, pt.y); maxY = Math.max(maxY, pt.y);
    }
    complexity += s.curves.length;
    for (const h of s.holes) {
      complexity += h.curves.length;
      const pts = h.getPoints(16);
      const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
      smallestHole = Math.min(smallestHole, Math.min(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)));
    }
  }
  const sourceSize = Math.max(maxX - minX, maxY - minY);
  const sf = 200 / sourceSize;
  const bevelSegments = complexity > 900 ? 8 : complexity > 450 ? 14 : complexity > 160 ? 24 : 32;
  const curveSegments = complexity > 900 ? 8 : complexity > 450 ? 12 : complexity > 160 ? 16 : 20;
  const steps = complexity > 900 ? 1 : 2;
  const bevelSize = Math.max(0.18 / sf, Math.min(SETTINGS.bevel / sf, smallestHole * 0.38));

  const geo = new THREE.ExtrudeGeometry(shapes, {
    depth: SETTINGS.depth / sf,
    bevelEnabled: true,
    bevelSize,
    bevelThickness: bevelSize * (2.4 / 1.45),
    bevelOffset: -0.2 * bevelSize,
    bevelSegments,
    curveSegments,
    steps,
  });
  geo.center();
  geo.scale(sf, -sf, sf);

  // Mirroring Y flipped the winding: swap vertices 1 and 2 of every triangle so normals face out.
  const swap = (attr: THREE.BufferAttribute) => {
    const n = attr.itemSize;
    for (let t = 0; t < attr.count; t += 3) {
      for (let c = 0; c < n; c++) {
        const a = attr.array[(t + 1) * n + c];
        (attr.array as Float32Array)[(t + 1) * n + c] = attr.array[(t + 2) * n + c];
        (attr.array as Float32Array)[(t + 2) * n + c] = a;
      }
    }
    attr.needsUpdate = true;
  };
  for (const name of Object.keys(geo.attributes)) swap(geo.attributes[name] as THREE.BufferAttribute);

  // Normals: flat caps, angle-weighted smoothed walls welded by position.
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const normals = new Float32Array(pos.count * 3);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const ab = new THREE.Vector3(), ac = new THREE.Vector3(), fn = new THREE.Vector3();
  const key = (i: number) => `${Math.round(pos.getX(i) * 1e4)},${Math.round(pos.getY(i) * 1e4)},${Math.round(pos.getZ(i) * 1e4)}`;
  const acc = new Map<string, THREE.Vector3>();
  const isCap = new Uint8Array(pos.count / 3);
  const angleAt = (p: THREE.Vector3, q: THREE.Vector3, r: THREE.Vector3) => {
    const u = q.clone().sub(p).normalize(), v = r.clone().sub(p).normalize();
    return Math.acos(THREE.MathUtils.clamp(u.dot(v), -1, 1));
  };
  for (let t = 0; t < pos.count / 3; t++) {
    a.fromBufferAttribute(pos, t * 3); b.fromBufferAttribute(pos, t * 3 + 1); c.fromBufferAttribute(pos, t * 3 + 2);
    fn.crossVectors(ab.subVectors(b, a), ac.subVectors(c, a)).normalize();
    if (Math.abs(fn.z) > 0.94) {
      isCap[t] = 1;
      const z = Math.sign(fn.z) || 1;
      for (let k = 0; k < 3; k++) normals.set([0, 0, z], (t * 3 + k) * 3);
      continue;
    }
    const corners = [a.clone(), b.clone(), c.clone()];
    for (let k = 0; k < 3; k++) {
      const w = angleAt(corners[k], corners[(k + 1) % 3], corners[(k + 2) % 3]);
      const id = key(t * 3 + k);
      const v = acc.get(id) ?? new THREE.Vector3();
      v.addScaledVector(fn, w);
      acc.set(id, v);
    }
  }
  for (let t = 0; t < pos.count / 3; t++) {
    if (isCap[t]) continue;
    for (let k = 0; k < 3; k++) {
      const v = acc.get(key(t * 3 + k))!.clone().normalize();
      normals.set([v.x, v.y, v.z], (t * 3 + k) * 3);
    }
  }
  geo.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
  return geo;
}

export default function ChromePlay({ className, background = "#07070a" }: { className?: string; background?: string }) {
  const host = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    THREE.ColorManagement.enabled = true;

    // No WebGL (old device, disabled GPU, blocked by the browser): skip the 3D button; the section still works.
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: "high-performance" });
    } catch {
      return;
    }
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.useLegacyLights = false;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    renderer.setPixelRatio(dpr);
    renderer.domElement.style.display = "block";
    renderer.domElement.style.width = "100%";
    renderer.domElement.style.height = "100%";
    el.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(background); // the section's colour; reflections come from the studio environment
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

    const camera = new THREE.PerspectiveCamera(36, 1, 1, 5000);
    camera.position.set(0, 0, 500); // spec: 420; pulled back a little so the floating cards have room around the mark
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.06;
    controls.enablePan = false;
    controls.enableZoom = false; // landing page: the wheel scrolls the page
    controls.minDistance = 150;
    controls.maxDistance = 900;
    controls.target.set(0, 0, 0);
    const coarse = window.matchMedia("(pointer: coarse)").matches;
    controls.enableRotate = !coarse; // phones: let the finger scroll the page
    controls.saveState();

    // Model
    const pal = palette(SETTINGS.color);
    const light = palette(SETTINGS.lightColor);
    const caps = new THREE.MeshPhysicalMaterial({
      color: pal.core,
      metalness: SETTINGS.metalness,
      roughness: SETTINGS.roughness,
      clearcoat: 1,
      clearcoatRoughness: 0.08,
      transmission: 0,
      ior: 1.48,
      thickness: 0,
      envMapIntensity: 2.3 * SETTINGS.reflection,
      iridescence: 0,
      side: THREE.FrontSide,
    });
    const walls = new THREE.MeshPhysicalMaterial({
      color: pal.side,
      emissive: pal.emissive,
      emissiveIntensity: 0.11,
      metalness: SETTINGS.metalness,
      roughness: Math.min(1, SETTINGS.roughness + 0.06),
      clearcoat: 1,
      transmission: 0,
      thickness: 0,
      envMapIntensity: 2.05 * SETTINGS.reflection,
      iridescence: 0,
      side: THREE.FrontSide,
    });
    const geometry = buildGeometry();
    const objectGroup = new THREE.Group();
    objectGroup.add(new THREE.Mesh(geometry, [caps, walls]));
    scene.add(objectGroup);

    // Lights (do not rotate)
    RectAreaLightUniformsLib.init();
    const lights = new THREE.Group();
    const p = SETTINGS.lightPower;
    lights.add(new THREE.AmbientLight(0x8babff, 0.08 * p));
    const rect = (color: THREE.Color, intensity: number, w: number, h: number, at: [number, number, number], look: [number, number, number]) => {
      const l = new THREE.RectAreaLight(color, intensity, w, h);
      l.position.set(...at);
      l.lookAt(...look);
      lights.add(l);
    };
    rect(light.fill, 5 * p, 240, 300, [-90, -40, 170], [0, 0, 0]);
    rect(light.rim, 24 * p, 72, 520, [-165, 20, -60], [-18, 0, 0]);
    rect(light.rim, 22 * p, 72, 520, [165, 10, -58], [18, 0, 0]);
    rect(light.key, 10 * p, 150, 300, [120, 90, 160], [0, 0, 0]);
    scene.add(lights);

    // Post: RenderPass → UnrealBloom → OutputPass (ACES + sRGB) → FXAA
    const composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, camera));
    const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.3, 0.5, 0.9);
    bloom.strength = SETTINGS.glow;
    bloom.radius = 0.5;
    bloom.threshold = 0.86;
    composer.addPass(bloom);
    composer.addPass(new OutputPass());
    const fxaa = new ShaderPass(FXAAShader);
    composer.addPass(fxaa);

    const resize = () => {
      const w = Math.max(1, el.clientWidth), h = Math.max(1, el.clientHeight);
      renderer.setPixelRatio(dpr);
      renderer.setSize(w, h, false);
      composer.setPixelRatio(dpr);
      composer.setSize(w, h);
      (fxaa.material.uniforms.resolution.value as THREE.Vector2).set(1 / (w * dpr), 1 / (h * dpr));
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(el);

    // Loop: only while visible; constant spin, no easing; off under reduced motion.
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let raf = 0;
    let last = 0;
    let visible = false;
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.05, last ? (now - last) / 1000 : 0);
      last = now;
      if (SETTINGS.spin && !reduced) objectGroup.rotation.y += dt * 0.4;
      controls.update();
      composer.render();
    };
    const io = new IntersectionObserver(([e]) => {
      if (e.isIntersecting && !visible) {
        visible = true;
        last = 0;
        raf = requestAnimationFrame(frame);
      } else if (!e.isIntersecting && visible) {
        visible = false;
        cancelAnimationFrame(raf);
      }
    });
    io.observe(el);
    composer.render();

    return () => {
      io.disconnect();
      ro.disconnect();
      cancelAnimationFrame(raf);
      controls.dispose();
      geometry.dispose();
      caps.dispose();
      walls.dispose();
      pmrem.dispose();
      scene.environment?.dispose();
      composer.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, [background]);

  return <div ref={host} className={className} aria-hidden />;
}
