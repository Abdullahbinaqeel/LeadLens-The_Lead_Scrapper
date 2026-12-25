/** Plays the landing page story: turns the scroll position into camera, lens and model positions. */
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { BOTH, INSIDE, LENS, OUTSIDE, TOWN, buildLens, buildSite, buildTown } from "./models";

/** One state per step of the page. Scrolling blends each state into the next. */
interface Key {
  sky: string; inside: string;                          // page colour, and the sky seen through the lens
  turn: number; tilt: number; far: number; aim: number; // camera: angle, height angle, distance, height it looks at
  at?: string; lx?: number; ly?: number;                // lens: a thing to look at, or a place on screen
  r: number; zoom: number; follow: number;              // lens: size, strength, how much it follows the pointer
  pins: number; signs: number; rise: number; apart: number; phone: number; flip: number; bend: number; scrim: number; wide: number;
}
const base: Key = { sky: "#6a1c33", inside: "#c6d0d6", turn: 0.55, tilt: 0.52, far: 37, aim: 0.6, lx: 0.1, ly: 0.06, r: 0.5, zoom: 1.4, follow: 1, pins: 0, signs: 1, rise: 0, apart: 0, phone: 0, flip: 0, bend: 1, scrim: 1, wide: 0 };
const close: Partial<Key> = { turn: 0.12, tilt: 0.1, far: 14.5, aim: 6.1, pins: 1, signs: 0, rise: 1, apart: 1, follow: 0.12, wide: 1, inside: "#efece6" };
export const KEYS: Key[] = [
  base,
  { ...base, sky: "#742640", inside: "#c6d0d6", turn: -0.35, tilt: 0.98, far: 38, aim: 0, lx: -0.12, ly: 0.12, r: 0.42, pins: 1, follow: 0.3 },
  { ...base, ...close, sky: "#651a30", at: "title", r: 0.36, zoom: 1.5 },
  { ...base, ...close, sky: "#651a30", at: "image", r: 0.4, zoom: 1.25, turn: 0.3 },
  { ...base, ...close, sky: "#5e1a2f", at: "phone", phone: 1, r: 0.36, zoom: 1.45, turn: -0.12 },
  { ...base, ...close, sky: "#702039", at: "letter", r: 0.52, zoom: 1.12, apart: 0, flip: 1, turn: 0 },
  { ...base, sky: "#6a1c33", inside: "#6a1c33", turn: -0.7, tilt: 0.5, far: 48, aim: 7.8, lx: 0, ly: 0, r: 2.6, zoom: 1, bend: 0, pins: 0, follow: 0, scrim: 0 },
];

const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const smooth = (v: number) => { const t = clamp(v); return t * t * t * (t * (t * 6 - 15) + 10); };
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
/** Comes down quickly and settles gently. */
const drop = (t: number) => 1 - Math.pow(1 - clamp(t), 4);

const DEPTH = 6, FOV = 28;

/** Takes a picture of the shop, which its website then uses. */
function photograph(renderer: THREE.WebGLRenderer, scene: THREE.Scene, town: ReturnType<typeof buildTown>) {
  const w = 1000, h = 920, cam = new THREE.PerspectiveCamera(50, w / h, 0.3, 60), out = document.createElement("canvas");
  cam.position.set(0.75, 0.95, 4.05); cam.lookAt(0.02, 1.08, 0.9); cam.layers.enable(INSIDE);
  [...town.pins, ...town.signs, ...town.cars].forEach((o) => { o.visible = false; });
  renderer.setPixelRatio(1); renderer.setSize(w, h, false); renderer.setClearColor("#c6d0d6", 1); renderer.shadowMap.needsUpdate = true; renderer.clear(); renderer.render(scene, cam);
  out.width = w; out.height = h; out.getContext("2d")!.drawImage(renderer.domElement, 0, 0);
  town.cars.forEach((o) => { o.visible = true; });
  return out;
}

export function mount(canvas: HTMLCanvasElement, stage: HTMLElement, story: HTMLElement, onLost: () => void): () => void {
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  renderer.autoClear = false;
  renderer.toneMapping = THREE.NeutralToneMapping; renderer.shadowMap.enabled = true; renderer.shadowMap.autoUpdate = false;

  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(FOV, 1, 1, 200);
  const room = new RoomEnvironment(), pmrem = new THREE.PMREMGenerator(renderer), env = pmrem.fromScene(room, 0.03);
  const sun = new THREE.DirectionalLight("#fff8ef", 2.55), sky = new THREE.HemisphereLight("#eef3f7", "#c9c4bc", 0.55);
  sun.position.set(-13, 12.5, 7); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.025; sun.shadow.radius = 3.5;
  Object.assign(sun.shadow.camera, { left: -12, right: 12, top: 12, bottom: -12, near: 1, far: 45 });
  sun.layers.enableAll(); sky.layers.enableAll();

  scene.environment = env.texture; scene.environmentIntensity = 0.42;
  const town = buildTown();
  scene.add(sun, sky, town.group, camera);
  const site = buildSite(photograph(renderer, scene, town)), lens = buildLens(env.texture);
  const fromShop = new THREE.Group();
  fromShop.add(site.root);
  camera.add(lens.group);
  scene.add(fromShop);

  const seen = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 });
  lens.uniforms.map.value = seen.texture;

  // Prepare every model and picture now, so nothing stutters the first time it scrolls into view.
  camera.layers.enableAll();
  renderer.compile(scene, camera);
  scene.traverse((o) => { for (const m of [(o as THREE.Mesh).material ?? []].flat()) { const map = (m as THREE.MeshBasicMaterial).map; if (map) renderer.initTexture(map); } });

  let w = 0, h = 0, wide = true, quality = Math.min(devicePixelRatio || 1, 1.75), frame = 0, visible = true, now = -1, last = 0;
  const pointer = new THREE.Vector2(), soft = new THREE.Vector2(), lensPos = new THREE.Vector3(0, 0, -DEPTH), before = new THREE.Vector3();
  const v = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3(), skyColor = new THREE.Color(), inColor = new THREE.Color(), other = new THREE.Color();
  let hasPointer = false, first = true, covered = false, settled = false, turnNo = 0;

  const resize = () => {
    w = stage.clientWidth; h = stage.clientHeight;
    if (!w || !h) return;
    wide = w >= 900;
    renderer.setPixelRatio(quality); renderer.setSize(w, h, false);
    const sharp = quality < 1.4 ? 1.25 : 1;
    seen.setSize(Math.round(w * quality * sharp), Math.round(h * quality * sharp));
    renderer.getDrawingBufferSize(lens.uniforms.res.value);
    camera.aspect = w / h;
    first = true;
  };

  /** 0 at the first step, 1 at the second, and so on. Each step rests a little before it moves on. */
  const progress = () => {
    const step = story.querySelector(".step")!.clientHeight || 1;
    return clamp(-story.getBoundingClientRect().top / step, 0, KEYS.length - 1);
  };

  const spot = (k: Key, out: THREE.Vector3) => {
    const half = DEPTH * Math.tan((FOV * Math.PI) / 360), unit = half * Math.min(1, camera.aspect);
    if (k.at) {
      site.anchors[k.at].getWorldPosition(out).applyMatrix4(camera.matrixWorldInverse);
      return out.multiplyScalar(DEPTH / -out.z);
    }
    return out.set(k.lx! * unit * 2, k.ly! * unit * 2, -DEPTH);
  };

  const place = (t: number, time: number) => {
    const i = Math.min(KEYS.length - 2, Math.floor(t)), A = KEYS[i], B = KEYS[i + 1], part = t - i, f = smooth((part - 0.22) / 0.72);
    const n = (key: "turn" | "tilt" | "far" | "aim" | "r" | "zoom" | "follow" | "signs" | "rise" | "apart" | "phone" | "flip" | "bend" | "scrim" | "wide") => mix(A[key], B[key], f);
    skyColor.set(A.sky).lerp(other.set(B.sky), f); inColor.set(A.inside).lerp(other.set(B.inside), f);
    // The lens is tone mapped, which takes a little off every channel and turns dark colours harsh. Add it back first.
    const low = Math.min(inColor.r, inColor.g, inColor.b), lost = low < 0.04 ? Math.sqrt(low / 6.25) - low : 0.04 * clamp((0.3 - low) / 0.26);
    inColor.r += lost; inColor.g += lost; inColor.b += lost;

    // Camera
    const drift = still ? 0 : Math.sin(time * 0.25) * 0.06;
    const turn = n("turn") + drift + soft.x * 0.1 + part * 0.08, tilt = n("tilt") - soft.y * 0.05;
    const fit = Math.max(1, (wide ? 1.75 : 1.02) / camera.aspect), far = n("far") * fit, aim = n("aim");
    camera.position.set(Math.sin(turn) * Math.cos(tilt) * far, aim + Math.sin(tilt) * far, Math.cos(turn) * Math.cos(tilt) * far);
    camera.lookAt(0, aim, 0);
    // Words sit on the left on wide screens and below on narrow ones, so the scene moves out of their way.
    const end = smooth(t - (KEYS.length - 2)), dx = wide ? 0.2 * (1 - end) : 0, dy = wide ? 0 : 0.2 * (1 - end) - 0.02 * end;
    camera.setViewOffset(w, h, -dx * w, dy * h, w, h);
    camera.updateMatrixWorld();

    // Town
    const fall = clamp((t - 0.35) / 0.95), gone = clamp((t - 1.3) / 0.4);
    town.pins.forEach((p, j) => {
      const q = clamp((fall - (j / town.pins.length) * 0.6) / 0.4);
      p.visible = q > 0 && gone < 1;
      p.position.y = p.userData.y + 14 * (1 - drop(q)); p.scale.setScalar(1 - gone || 0.001);
    });
    const signs = n("signs");
    town.signs.forEach((s) => { s.visible = signs > 0.02; s.position.y = s.userData.y + 0.7 + (t > 0.3 && t < 5.5 ? 1 : 0) * Math.min(1, fall * 2); (s.material as THREE.SpriteMaterial).opacity = signs; });
    town.cars.forEach((c, j) => {
      const s = ((still ? 0 : time * 0.7) + j * 6.4) % 20, side = Math.floor(s / 5), q = s - side * 5 - 2.5, lane = 2.5;
      const [x, z] = side === 0 ? [q, lane] : side === 1 ? [lane, -q] : side === 2 ? [-q, -lane] : [-lane, q];
      c.position.set(x, 0.05, z); c.rotation.y = side * (Math.PI / 2) + Math.PI / 2;
    });

    // The website comes up out of the shop, comes apart, turns over, and goes back in.
    const rise = n("rise"), apart = n("apart"), phone = n("phone"), flip = n("flip"), size = smooth(rise * 1.15);
    fromShop.visible = rise > 0.01;
    fromShop.position.set(0, mix(1.2, 6.1, rise), 0); fromShop.scale.setScalar(Math.max(0.001, size));
    fromShop.rotation.set(-0.06 * (1 - flip), mix(-0.42, 0, flip) + (1 - rise) * -3.4 + flip * Math.PI, 0);
    site.slabs.forEach(({ group, lift }) => {
      group.position.z = lift * apart * 0.62 + (lift ? 0.07 : 0);
      if (lift) { group.visible = flip < 0.5; group.scale.setScalar(lift > 1.5 ? Math.max(0.001, phone) : 1); }
    });
    fromShop.updateMatrixWorld(true);

    // Lens
    const half = DEPTH * Math.tan((FOV * Math.PI) / 360), across = half * camera.aspect;
    v.lerpVectors(spot(A, a), spot(B, b), f);
    if (KEYS[Math.round(t)].at === "letter") v.x += (still ? 0 : Math.sin(time * 0.55)) * half * 0.16 * flip;
    const follow = n("follow");
    if (hasPointer) {
      const px = clamp(soft.x * across - dx * 2 * across, wide ? -across * 0.42 : -across, across * 0.55), py = clamp(soft.y * half, -half * 0.5, half * 0.6);
      v.x += (px - v.x) * follow * 0.85; v.y += (py - v.y) * follow * 0.85;
    } else if (!still) { const m = Math.min(half, across); v.x += Math.sin(time * 0.5) * m * 0.2 * follow; v.y += Math.cos(time * 0.37) * m * 0.14 * follow; }
    const r = Math.min(half, across * 1.12) * n("r"), size2 = r * mix(1, Math.max(1, camera.aspect), end);
    before.copy(lensPos); lensPos.copy(v);
    lens.group.position.copy(v); lens.group.scale.setScalar(size2);
    const sway = first || still ? 0 : 1, bend = n("bend");
    lens.group.rotation.set(clamp((before.y - v.y) * 2 * sway, -0.35, 0.35) * bend - 0.08 * bend, clamp((v.x - before.x) * 2 * sway, -0.35, 0.35) * bend - 0.12 * bend, clamp((before.x - v.x) * 0.8 * sway, -0.2, 0.2));
    lens.uniforms.zoom.value = n("zoom"); lens.uniforms.bend.value = bend;
    camera.updateMatrixWorld(true);
    lens.group.getWorldPosition(a).project(camera);
    lens.uniforms.center.value.set(a.x / 2 + 0.5, a.y / 2 + 0.5);

    // Only the part of the full-colour drawing that the lens can show is needed.
    const reach = ((size2 / half) * seen.height * 1.3) / 2 / Math.min(1, lens.uniforms.zoom.value * 0.75);
    seen.scissorTest = true;
    const x0 = clamp((a.x / 2 + 0.5) * seen.width - reach, 0, seen.width - 1), y0 = clamp((a.y / 2 + 0.5) * seen.height - reach, 0, seen.height - 1);
    seen.scissor.set(Math.floor(x0), Math.floor(y0), Math.ceil(clamp(x0 + reach * 2, 1, seen.width) - x0), Math.ceil(clamp(y0 + reach * 2, 1, seen.height) - y0));
    covered = end > 0.999;

    stage.style.setProperty("--sky", `#${skyColor.getHexString()}`);
    stage.style.setProperty("--scrim", String(n("scrim"))); stage.style.setProperty("--wide", String(n("wide")));
    first = false;
  };

  const layers = (...list: number[]) => { camera.layers.disableAll(); list.forEach((l) => camera.layers.enable(l)); };
  const draw = () => {
    // 1. What the lens sees, in full colour.
    if (still || turnNo++ % (settled ? 4 : 2) === 0) renderer.shadowMap.needsUpdate = true;
    layers(TOWN, BOTH, INSIDE); scene.overrideMaterial = null;
    renderer.setRenderTarget(seen); renderer.setClearColor(inColor, 1); renderer.clear(); renderer.render(scene, camera);
    // 2. What the bare eye sees: a white model, then the few things that are always in colour.
    renderer.setRenderTarget(null); renderer.setClearColor(skyColor, 1); renderer.clear();
    if (!covered) {
      layers(TOWN); scene.overrideMaterial = town.plaster; renderer.render(scene, camera);
      scene.overrideMaterial = null; layers(BOTH, OUTSIDE); renderer.render(scene, camera);
    }
    // 3. The lens on top.
    renderer.clearDepth(); layers(LENS); renderer.render(scene, camera);
  };

  let slow = 0, count = 0;
  const tick = (ms: number) => {
    frame = 0;
    const dt = Math.min(0.05, (ms - last) / 1000 || 0.016), goal = progress();
    // If the computer cannot keep up, draw fewer pixels.
    if (last && ms - last < 250) { slow += ms - last; if (++count === 45) { if (slow / count > 30 && quality > 0.85) { quality = Math.max(0.85, quality * 0.8); resize(); } slow = count = 0; } }
    last = ms;
    now = now < 0 || still ? (still ? Math.round(goal) : goal) : now + (goal - now) * (1 - Math.exp(-dt * 7));
    if (Math.abs(goal - now) < 0.0004) now = goal;
    settled = now === goal;
    soft.lerp(pointer, 1 - Math.exp(-dt * 6));
    place(now, still ? 0 : ms / 1000); draw();
    if (visible && !still) frame = requestAnimationFrame(tick);
  };
  const wake = () => { if (!frame && visible) { last = 0; frame = requestAnimationFrame(tick); } };

  const move = (e: PointerEvent) => {
    if (e.pointerType === "touch" || still) return;
    hasPointer = true; pointer.set((e.clientX / w) * 2 - 1, 1 - (e.clientY / h) * 2);
  };
  const seenBy = new IntersectionObserver(([e]) => { visible = e.isIntersecting; wake(); });
  const sized = new ResizeObserver(() => { resize(); wake(); });
  sized.observe(stage); seenBy.observe(stage);
  addEventListener("pointermove", move, { passive: true });
  canvas.addEventListener("webglcontextlost", onLost);
  if (still) addEventListener("scroll", wake, { passive: true });
  resize(); place(progress(), 0); draw(); wake();

  return () => {
    cancelAnimationFrame(frame); visible = false; sized.disconnect(); seenBy.disconnect();
    canvas.removeEventListener("webglcontextlost", onLost); removeEventListener("pointermove", move); removeEventListener("scroll", wake);
    scene.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose?.();
      for (const x of m.material ? [m.material].flat() : []) { (x as THREE.MeshBasicMaterial).map?.dispose(); x.dispose(); }
    });
    town.plaster.dispose(); town.ground.dispose(); seen.dispose(); env.dispose(); pmrem.dispose(); room.dispose(); renderer.dispose(); renderer.forceContextLoss();
  };
}
