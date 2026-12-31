'use client';
import { useEffect, useRef } from 'react';
import * as THREE from 'three';

/**
 * Animated 3D background for the sign-in page: rounded glass cylinders standing on a pearl-white floor in two
 * flowing audio waveforms, laid out to match /branding/login/crystal-wave.webp (the static fallback).
 *
 * Layout is authored in the reference image's pixels (1672 x 941) and mapped to the screen like CSS
 * background-size: cover, then projected onto the floor. So the 3D scene lines up with the fallback image at every
 * window size, and the white space behind the form stays empty.
 *
 * Each cylinder is a capsule standing on an opaque floor. Its visible height changes by moving it up or down through
 * the floor, so the rounded top never stretches. Loaded lazily (next/dynamic) only when WebGL works and the user has
 * not asked for reduced motion.
 */
const REF_W = 1672, REF_H = 941;
type Key = readonly [x: number, y: number, r: number, h: number]; // base point, radius and visible height, in reference px

/** Bottom-left row: the large cylinders, getting smaller towards the centre. Placed exactly. */
const ROW: Key[] = [
  [57, 885, 56, 380], [168, 884, 50, 300], [268, 882, 46, 245], [362, 880, 42, 195], [450, 878, 38, 160], [528, 875, 33, 120],
  [597, 872, 28, 86], [660, 870, 25, 72], [718, 868, 22, 58], [770, 866, 19, 46], [818, 864, 16, 34], [860, 862, 13, 24], [900, 860, 9, 14],
];
/** The long wave: up the left side, along the top through the centre, rising to the upper right. Cylinders are spaced along it. */
const WAVE: Key[] = [
  [245, 565, 14, 62], [215, 530, 15, 70], [180, 495, 15, 72], [140, 455, 15, 78], [100, 420, 15, 85], [62, 395, 14, 80], [45, 360, 14, 90],
  [55, 325, 14, 95], [85, 300, 14, 100], [130, 290, 14, 95], [190, 285, 13, 100], [250, 282, 13, 100], [300, 285, 12, 85], [350, 290, 11, 60],
  [400, 292, 10, 45], [460, 290, 9, 35], [520, 285, 9, 40], [570, 282, 8, 30], [620, 282, 7, 18], [680, 282, 6, 12], [760, 280, 5, 8],
  [850, 277, 5, 8], [930, 275, 6, 12], [990, 270, 8, 22], [1040, 262, 9, 35], [1090, 258, 11, 50], [1140, 255, 13, 70], [1190, 258, 13, 65],
  [1240, 262, 14, 85], [1290, 272, 16, 150], [1340, 282, 17, 170], [1390, 295, 16, 120], [1440, 305, 19, 200], [1490, 315, 20, 270],
  [1540, 322, 20, 240], [1590, 330, 22, 330], [1640, 338, 21, 280], [1700, 346, 21, 260],
];
/** Royal blue, crystal blue, turquoise and aqua glass. */
const FAMILIES = [
  { tint: '#9cc0ff', solid: '#2563EB', attenuation: '#2563EB', distance: 1.1 },
  { tint: '#a8dcff', solid: '#0099FF', attenuation: '#0099FF', distance: 1.6 },
  { tint: '#b4f1ee', solid: '#00C9B7', attenuation: '#00C9B7', distance: 2.6 },
  { tint: '#d6f8fd', solid: '#67E8F9', attenuation: '#38d6f0', distance: 2.8 },
] as const;

/**
 * A bright studio for reflections: a white-to-pale-blue dome with tall soft light strips around it, so the glass
 * picks up long vertical highlights (as in the reference) rather than small square glints.
 */
function studio() {
  const env = new THREE.Scene();
  const dome = new THREE.Mesh(new THREE.SphereGeometry(20, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    vertexShader: 'varying vec3 v; void main(){ v = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: 'varying vec3 v; void main(){ float t = clamp(v.y*0.5+0.5,0.0,1.0); vec3 c = mix(vec3(0.80,0.88,1.0), vec3(1.0), smoothstep(0.25,0.85,t)); gl_FragColor = vec4(c,1.0); }',
  }));
  env.add(dome);
  const strip = new THREE.BoxGeometry(1.2, 16, 0.2);
  const glow = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 3.2, 3.2) });
  for (const [x, z, ry] of [[-8, -6, 0.9], [8, -5, -0.9], [-9, 5, 2.2], [9, 6, -2.2], [0, -10, 0]] as const) {
    const m = new THREE.Mesh(strip, glow); m.position.set(x, 2, z); m.rotation.y = ry; env.add(m);
  }
  return { env, dispose: () => { dome.geometry.dispose(); (dome.material as THREE.Material).dispose(); strip.dispose(); glow.dispose(); } };
}
const CAP_LENGTH = 18; // capsule body length for radius 1; tall enough for the slimmest, tallest cylinder

interface Item { family: number; key: Key; along: number; seed: number }

function lerpKey(a: Key, b: Key, t: number): Key { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t, a[3] + (b[3] - a[3]) * t]; }

/** Walks the wave polyline and drops a cylinder every ~2 diameters, so small ones sit close together like the reference. */
function spaced(keys: Key[], gap: number): Key[] {
  const out: Key[] = [];
  const seg = keys.slice(1).map((k, i) => Math.hypot(k[0] - keys[i]![0], k[1] - keys[i]![1]));
  let i = 0, into = 0;
  while (i < seg.length) {
    const k = lerpKey(keys[i]!, keys[i + 1]!, into / seg[i]!);
    out.push(k);
    let step = k[2] * gap;
    while (i < seg.length && into + step > seg[i]!) { step -= seg[i]! - into; into = 0; i++; }
    into += step;
  }
  return out;
}

function buildItems(low: boolean): Item[] {
  const hash = (n: number) => { const s = Math.sin(n * 127.1) * 43758.5453; return s - Math.floor(s); };
  const wave = spaced(WAVE, low ? 2.7 : 2.15);
  const items: Item[] = [];
  ROW.forEach((key, i) => items.push({ key, family: [0, 2, 3, 0, 2, 3, 0, 2, 3, 0, 2, 3, 0][i]!, along: i * 90, seed: hash(i + 1) }));
  let along = 0;
  wave.forEach((k, i) => {
    // An audio texture on top of the envelope: neighbouring cylinders differ, like a real waveform.
    const texture = 0.72 + 0.28 * (0.5 + 0.5 * Math.sin(i * 1.7) * Math.cos(i * 0.53));
    items.push({ key: [k[0], k[1], k[2], k[3] * texture], family: (i * 7 + Math.floor(i / 3)) % 4, along: (along += k[2] * 2.2), seed: hash(i + 101) });
  });
  return items;
}

export interface CrystalWaveProps { paused: boolean; onReady: () => void; onFail: () => void }

export default function CrystalWave({ paused, onReady, onFail }: CrystalWaveProps) {
  const host = useRef<HTMLDivElement>(null);
  const pausedRef = useRef(paused);
  const control = useRef<{ setPaused: (p: boolean) => void } | null>(null);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const low = window.innerWidth < 768 || matchMedia('(pointer: coarse)').matches || (navigator.hardwareConcurrency ?? 8) <= 4;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: !low, alpha: false, powerPreference: low ? 'low-power' : 'high-performance' });
    } catch { onFail(); return; }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, low ? 1.25 : 1.75));
    renderer.toneMapping = THREE.NeutralToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.domElement.setAttribute('aria-hidden', 'true');
    renderer.domElement.dataset.tier = low ? 'low' : 'high';
    renderer.domElement.style.display = 'block';
    el.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const PEARL = new THREE.Color('#F8FAFC');
    scene.background = PEARL;
    const pmrem = new THREE.PMREMGenerator(renderer);
    const room = studio();
    const envTarget = pmrem.fromScene(room.env, 0.02);
    scene.environment = envTarget.texture;
    scene.environmentIntensity = 1;

    // A long lens from far away and fairly low, like the reference render: cylinders stay upright across the screen
    // instead of leaning outwards near the edges.
    const camera = new THREE.PerspectiveCamera(12, 1, 1, 400);
    const camBase = new THREE.Vector3(0, 26, 56), lookAt = new THREE.Vector3(0, 0, 0);
    camera.position.copy(camBase); camera.lookAt(lookAt);

    // Opaque floor (hides the sunken part of each capsule) plus a separate plane that only shows soft blue-tinted shadows.
    const floorGeo = new THREE.PlaneGeometry(200, 200);
    const floorMat = new THREE.MeshBasicMaterial({ color: PEARL, toneMapped: false });
    const floor = new THREE.Mesh(floorGeo, floorMat); floor.rotation.x = -Math.PI / 2; scene.add(floor);
    const shadowMat = new THREE.ShadowMaterial({ color: new THREE.Color('#1e4fd6'), opacity: low ? 0.1 : 0.13, transparent: true });
    const shadowPlane = new THREE.Mesh(floorGeo, shadowMat); shadowPlane.rotation.x = -Math.PI / 2; shadowPlane.position.y = 0.002; shadowPlane.receiveShadow = true; scene.add(shadowPlane);

    // Low sun from the back left: long shadows fall towards the lower right, as in the reference.
    const sun = new THREE.DirectionalLight('#ffffff', 2.2);
    sun.position.set(-14, 11, -11); sun.castShadow = true;
    sun.shadow.mapSize.set(low ? 1024 : 2048, low ? 1024 : 2048);
    sun.shadow.radius = 6; sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.02;
    Object.assign(sun.shadow.camera, { left: -26, right: 26, top: 26, bottom: -26, near: 0.5, far: 90 });
    scene.add(sun, sun.target);
    // A slow-moving highlight so reflections travel across the glass.
    const glint = new THREE.PointLight('#e0f2fe', 60, 60, 2); glint.position.set(4, 6, 4); scene.add(glint);
    scene.add(new THREE.HemisphereLight('#ffffff', '#dbeafe', 0.6));

    const geometry = new THREE.CapsuleGeometry(1, CAP_LENGTH, low ? 5 : 8, low ? 16 : 28, 1);
    const materials = FAMILIES.map((f) => low
      ? new THREE.MeshPhysicalMaterial({ color: f.tint, transparent: true, opacity: 0.42, roughness: 0.06, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.05, envMapIntensity: 1.4, depthWrite: true })
      : new THREE.MeshPhysicalMaterial({ color: f.tint, transmission: 1, thickness: 0.32, ior: 1.45, roughness: 0.03, metalness: 0, attenuationColor: new THREE.Color(f.attenuation), attenuationDistance: f.distance, clearcoat: 1, clearcoatRoughness: 0.02, dispersion: 0.25, specularIntensity: 1, envMapIntensity: 1.25 }));

    const items = buildItems(low);
    const byFamily = FAMILIES.map((_, f) => items.filter((it) => it.family === f));
    const meshes = byFamily.map((list, f) => {
      const m = new THREE.InstancedMesh(geometry, materials[f]!, list.length);
      m.castShadow = true; m.frustumCulled = false; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      scene.add(m);
      return m;
    });

    // Screen layout → world: base position, world radius and world height per cylinder (recomputed on resize).
    type Placed = { x: number; z: number; r: number; h: number };
    let placed: Placed[][] = byFamily.map(() => []);
    const ray = new THREE.Raycaster(), ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), hit = new THREE.Vector3(), tmp = new THREE.Vector3(), ndc = new THREE.Vector2();
    let width = 1, height = 1;
    const layout = () => {
      width = Math.max(1, el.clientWidth); height = Math.max(1, el.clientHeight);
      renderer.setSize(width, height, false);
      renderer.domElement.style.width = '100%'; renderer.domElement.style.height = '100%';
      camera.aspect = width / height; camera.position.copy(camBase); camera.lookAt(lookAt); camera.updateProjectionMatrix(); camera.updateMatrixWorld();
      const scale = Math.max(width / REF_W, height / REF_H), ox = (width - REF_W * scale) / 2, oy = (height - REF_H * scale) / 2;
      const tanHalf = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
      placed = byFamily.map((list) => list.map(({ key: [x, y, r, h] }) => {
        ndc.set(((ox + x * scale) / width) * 2 - 1, -(((oy + y * scale) / height) * 2 - 1));
        ray.setFromCamera(ndc, camera);
        if (!ray.ray.intersectPlane(ground, hit)) return { x: 0, z: -999, r: 0, h: 0 };
        // World size of one screen pixel at a point, from its depth along the view axis (not its distance, which
        // overstates size away from the centre of the screen).
        const perPixelAt = (v: THREE.Vector3) => (2 * -tmp.copy(v).applyMatrix4(camera.matrixWorldInverse).z * tanHalf) / height;
        const lean = Math.sqrt(Math.max(0.05, 1 - ray.ray.direction.y ** 2)); // vertical lengths look shorter from above
        const wh = (h * scale * perPixelAt(hit)) / lean;
        // Size the radius where the cylinder's body is (half-way up), which is nearer the camera than its base.
        const mid = new THREE.Vector3(hit.x, wh / 2, hit.z);
        return { x: hit.x, z: hit.z, r: r * scale * perPixelAt(mid), h: wh };
      }));
      const centre = new THREE.Vector3();
      ray.setFromCamera(ndc.set(0, 0), camera); ray.ray.intersectPlane(ground, centre);
      sun.target.position.copy(centre); sun.position.set(centre.x - 14, 11, centre.z - 11); sun.shadow.camera.updateProjectionMatrix();
    };

    const m4 = new THREE.Matrix4(), pos = new THREE.Vector3(), quat = new THREE.Quaternion(), scl = new THREE.Vector3();
    const pose = (t: number) => {
      byFamily.forEach((list, f) => {
        const mesh = meshes[f]!, spots = placed[f]!;
        list.forEach((it, i) => {
          const p = spots[i]!;
          // A slow wave travelling along each line, plus a gentle independent breath per cylinder. No randomness per frame.
          const swell = 1 + 0.1 * Math.sin(t * 0.75 - it.along * 0.011) + 0.04 * Math.sin(t * 0.33 + it.seed * 6.283);
          const visible = p.h * swell, total = p.r * (CAP_LENGTH + 2);
          pos.set(p.x, Math.min(visible, total) - total / 2, p.z); scl.setScalar(p.r);
          mesh.setMatrixAt(i, m4.compose(pos, quat, scl));
        });
        mesh.instanceMatrix.needsUpdate = true;
      });
    };

    // Gentle parallax: the camera drifts a little towards the pointer.
    const aim = { x: 0, y: 0 }, now = { x: 0, y: 0 };
    const onPointer = (e: PointerEvent) => { aim.x = (e.clientX / window.innerWidth) * 2 - 1; aim.y = (e.clientY / window.innerHeight) * 2 - 1; };
    window.addEventListener('pointermove', onPointer, { passive: true });

    const clock = new THREE.Clock();
    let elapsed = 0, ready = false, running = false;
    // Watchdog: if the device cannot draw the scene smoothly, hand back to the still image instead of slowing the page.
    const slow: number[] = [];
    let judged = false, gaveUp = false;
    const frame = () => {
      const dt = clock.getDelta();
      if (!judged && ready && running && !document.hidden) {
        slow.push(dt);
        if (slow.length >= 45) {
          judged = true;
          const median = [...slow].sort((a, b) => a - b)[Math.floor(slow.length / 2)]!;
          if (median > 1 / 24) { gaveUp = true; stop(); onFail(); return; }
        }
      }
      elapsed += Math.min(dt, 0.05);
      now.x += (aim.x - now.x) * 0.035; now.y += (aim.y - now.y) * 0.035;
      camera.position.set(camBase.x + now.x * 1.2, camBase.y - now.y * 0.5, camBase.z); camera.lookAt(lookAt);
      glint.position.set(Math.sin(elapsed * 0.21) * 14, 6, Math.cos(elapsed * 0.17) * 8);
      scene.environmentRotation.y = Math.sin(elapsed * 0.06) * 0.5;
      pose(elapsed);
      renderer.render(scene, camera);
      if (!ready) { ready = true; onReady(); }
    };
    const start = () => { if (gaveUp || running || pausedRef.current || document.hidden) return; running = true; clock.getDelta(); renderer.setAnimationLoop(frame); };
    const stop = () => { running = false; slow.length = 0; renderer.setAnimationLoop(null); };
    control.current = { setPaused: (p) => { pausedRef.current = p; if (p) stop(); else start(); } };

    let queued = 0;
    const resize = new ResizeObserver(() => { cancelAnimationFrame(queued); queued = requestAnimationFrame(() => { layout(); if (!running) frame(); }); });
    resize.observe(el);
    const onVisibility = () => { if (document.hidden) stop(); else start(); };
    document.addEventListener('visibilitychange', onVisibility);
    const onLost = (e: Event) => { e.preventDefault(); stop(); onFail(); };
    renderer.domElement.addEventListener('webglcontextlost', onLost);

    layout();
    frame(); // one still frame straight away, also when paused
    start();

    return () => {
      stop(); cancelAnimationFrame(queued); resize.disconnect(); control.current = null;
      window.removeEventListener('pointermove', onPointer);
      document.removeEventListener('visibilitychange', onVisibility);
      renderer.domElement.removeEventListener('webglcontextlost', onLost);
      meshes.forEach((m) => { scene.remove(m); m.dispose(); });
      geometry.dispose(); materials.forEach((m) => m.dispose()); floorGeo.dispose(); floorMat.dispose(); shadowMat.dispose();
      envTarget.dispose(); pmrem.dispose(); room.dispose(); sun.shadow.map?.dispose(); sun.dispose(); glint.dispose();
      renderer.dispose(); renderer.domElement.remove();
    };
    // onReady/onFail are stable callbacks from the page; the scene is built once per mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => { pausedRef.current = paused; control.current?.setPaused(paused); }, [paused]);

  return <div ref={host} className="absolute inset-0" />;
}
