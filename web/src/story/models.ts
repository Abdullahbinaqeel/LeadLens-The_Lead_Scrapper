/** Everything that is modelled for the landing page: the city model, the shop's website and the lens. */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

/**
 * Who sees what. The scene is drawn twice: once as the lens sees it, once as the bare eye does.
 * TOWN shows its real materials through the lens and is a white plaster model outside it.
 */
export const TOWN = 0, BOTH = 1, LENS = 2, INSIDE = 3, OUTSIDE = 4;

const INK = "#1b1e21", GREY = "#6d7175", ACCENT = "#b5304f", PAPER = "#fbfaf8";
const HEAD = '"Geologica Variable", system-ui, sans-serif', BODY = '"Instrument Sans Variable", system-ui, sans-serif';

/* ---------- Materials ---------- */

/** A colour and a surface pattern. The patterns are drawn by the shader below, so no image files are needed. */
type Mat = [color: string, surface: number];
const PLAIN = 0, BRICK = 1, STONE = 2, GLASS = 3, LEAF = 4, ASPHALT = 5, SLATE = 6, WOOD = 7, PAVING = 8, PAINT = 9;
const M = {
  red: ["#8f5847", BRICK], brown: ["#77584a", BRICK], buff: ["#b59c80", BRICK], pale: ["#c9bfb0", BRICK],
  lime: ["#cbc3b5", STONE], concrete: ["#a7a6a2", STONE], render: ["#dcd8cf", PLAIN], trim: ["#e2ddd3", PLAIN], dark: ["#2c2f32", PLAIN], frame: ["#3a3d40", PLAIN],
  slate: ["#565a5f", SLATE], gravel: ["#8f8d88", ASPHALT], road: ["#4c4d4f", ASPHALT], line: ["#d8d6d0", PLAIN], paving: ["#b8b3a9", PAVING], kerb: ["#cfcac0", PLAIN],
  grass: ["#78845a", LEAF], leaf: ["#59683f", LEAF], leaf2: ["#6d7a4a", LEAF], bark: ["#5d4c3f", WOOD], wood: ["#7a5a42", WOOD], steel: ["#9a9da0", PAINT],
  canvas: ["#6f2a3d", PLAIN], shopfront: ["#33242a", PAINT], pot: ["#4a4a48", PLAIN],
} satisfies Record<string, Mat>;
const PANES: Mat[] = [["#1f282e", GLASS], ["#2a353c", GLASS], ["#36424a", GLASS], ["#1a2227", GLASS], ["#8f8777", GLASS]];

/** Adds the surface patterns and soft shading in corners to a standard material. */
function surface(mat: THREE.MeshStandardMaterial, ground: THREE.Texture, patterns: boolean) {
  mat.onBeforeCompile = (s) => {
    s.uniforms.ground = { value: ground };
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nattribute float kind; varying float vKind; varying vec3 vAt, vFace;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvKind = kind; vAt = position; vFace = normal;");
    s.fragmentShader = s.fragmentShader.replace("#include <common>", `#include <common>
      uniform sampler2D ground; varying float vKind; varying vec3 vAt, vFace;
      float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
      float grain(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
      // Joints between bricks, slabs or tiles. Fades out where they would be finer than a pixel.
      float joints(vec2 p, float width, out float id){
        p.x += 0.5 * mod(floor(p.y), 2.0); vec2 f = abs(fract(p) - 0.5), w = fwidth(p); id = hash(floor(p) + 3.7);
        vec2 e = smoothstep(vec2(0.5 - width) - w, vec2(0.5 - width) + w, f);
        return max(e.x, e.y) * (1.0 - smoothstep(0.25, 0.7, max(w.x, w.y))); }`)
      .replace("#include <color_fragment>", `#include <color_fragment>
      vec3 face = abs(vFace); vec2 q = face.y > 0.6 ? vAt.xz : face.x > face.z ? vAt.zy : vAt.xy;
      float k = floor(vKind + 0.5), rough = 0.86, id = 0.0;
      ${patterns ? `
      float cloud = grain(q * 2.3) * 0.6 + grain(q * 9.0) * 0.4;
      if (k == 1.0) { float j = joints(q / vec2(0.2, 0.068), 0.07, id); diffuseColor.rgb *= 0.78 + 0.34 * id * (1.0 - smoothstep(0.2, 0.8, fwidth(q.y / 0.068))) + 0.12 * cloud; diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.5, 0.47, 0.43), j * 0.6); rough = 0.92; }
      else if (k == 2.0) { float j = joints(q / vec2(0.72, 0.36), 0.012, id); diffuseColor.rgb *= (0.86 + 0.1 * id + 0.12 * cloud) * (1.0 - 0.3 * j); }
      else if (k == 3.0) { rough = 0.07; diffuseColor.rgb *= 0.7 + 0.6 * smoothstep(-0.3, 0.5, sin(q.x * 1.7 + q.y * 1.1)); }
      else if (k == 4.0) { diffuseColor.rgb *= 0.62 + 0.7 * grain(vAt.xz * 6.0 + vAt.y * 5.0) * 0.6 + 0.45 * grain(vAt.xz * 26.0 + vAt.y * 21.0) * 0.8; rough = 0.95; }
      else if (k == 5.0) { diffuseColor.rgb *= 0.82 + 0.22 * grain(q * 2.0) + 0.16 * hash(floor(q * 60.0)); rough = 0.94; }
      else if (k == 6.0) { float j = joints(q / vec2(0.2, 0.13), 0.05, id); diffuseColor.rgb *= (0.8 + 0.35 * id) * (1.0 - 0.45 * j); rough = 0.7; }
      else if (k == 7.0) { diffuseColor.rgb *= 0.74 + 0.5 * grain(vec2(atan(vAt.x, vAt.z) * 9.0, vAt.y * 26.0)); rough = 0.55; }
      else if (k == 8.0) { float j = joints(q / vec2(0.34), 0.025, id); diffuseColor.rgb *= (0.86 + 0.16 * id + 0.08 * cloud) * (1.0 - 0.3 * j); }
      else if (k == 9.0) { rough = 0.28; }
      else { diffuseColor.rgb *= 0.92 + 0.12 * cloud; }` : `if (k == 3.0) { rough = 0.35; diffuseColor.rgb *= 0.74; }`}
      if (face.y < 0.6) diffuseColor.rgb *= mix(0.6, 1.0, smoothstep(-0.1, 1.0, vAt.y));
      else if (k == 4.0 && vAt.y > 0.1) diffuseColor.rgb *= 1.0;
      else if ((k == 4.0 || k == 5.0 || k == 8.0) && vAt.y < 0.2) diffuseColor.rgb *= texture2D(ground, vAt.xz / 20.0 + 0.5).r;`)
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor = rough;");
  };
  mat.customProgramCacheKey = () => `surface-${patterns}`;
  return mat;
}

/* ---------- City ---------- */

class Kit {
  parts: THREE.BufferGeometry[] = [];
  at = new THREE.Matrix4();
  add(geo: THREE.BufferGeometry, m: Mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)).setPosition(x, y, z));
    g.applyMatrix4(this.at);
    const c = new THREE.Color(m[0]), n = g.attributes.position.count, a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) c.toArray(a, i * 3);
    g.setAttribute("color", new THREE.BufferAttribute(a, 3));
    g.setAttribute("kind", new THREE.BufferAttribute(new Float32Array(n).fill(m[1]), 1));
    g.deleteAttribute("uv");
    this.parts.push(g);
  }
  box(w: number, h: number, d: number, m: Mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
    this.add(new THREE.BoxGeometry(w, h, d), m, x, y, z, rx, ry, rz);
  }
  tube(top: number, bottom: number, h: number, m: Mat, x = 0, y = 0, z = 0, sides = 20) {
    this.add(new THREE.CylinderGeometry(top, bottom, h, sides), m, x, y, z);
  }
  /** With `trim`, leaves out the backs and undersides, which the camera never gets to see. */
  mesh(mat: THREE.Material, trim = false): THREE.Mesh {
    let geo = mergeGeometries(this.parts);
    if (trim) {
      const nor = geo.attributes.normal, keep: number[] = [];
      for (let i = 0; i < nor.count; i += 3) if (nor.getZ(i) > -0.95 && nor.getY(i) > -0.95) keep.push(i, i + 1, i + 2);
      const small = new THREE.BufferGeometry();
      for (const [name, at] of Object.entries(geo.attributes)) {
        const n = at.itemSize, out = new Float32Array(keep.length * n);
        keep.forEach((v, i) => { for (let j = 0; j < n; j++) out[i * n + j] = at.array[v * n + j]; });
        small.setAttribute(name, new THREE.BufferAttribute(out, n));
      }
      geo.dispose(); geo = small;
    }
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = m.receiveShadow = true;
    this.parts.forEach((p) => p.dispose());
    return m;
  }
}

/** The same "random" numbers on every visit. */
let seed = 7;
const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const pane = () => PANES[rand() < 0.14 ? 4 : Math.floor(rand() * 4)];

type Kind = "none" | "ok" | "unchecked";
interface Lot { x: number; z: number; w: number; d: number; floors: number; wall: Mat; style: "sash" | "strip" | "house"; kind: Kind; label: string }
const LOTS: Lot[] = [
  { x: -5.95, z: -5, w: 1.75, d: 2.9, floors: 7, wall: M.red, style: "sash", kind: "none", label: "Gym: no website" },
  { x: -4.1, z: -5.1, w: 1.7, d: 2.7, floors: 5, wall: M.lime, style: "sash", kind: "ok", label: "" },
  { x: -0.95, z: -5.2, w: 1.75, d: 2.7, floors: 9, wall: M.concrete, style: "strip", kind: "ok", label: "Dentist: weak on phones" },
  { x: 0.95, z: -5.1, w: 1.75, d: 2.8, floors: 6, wall: M.buff, style: "sash", kind: "ok", label: "" },
  { x: 4.1, z: -5.1, w: 1.7, d: 2.7, floors: 5, wall: M.pale, style: "sash", kind: "unchecked", label: "" },
  { x: 5.95, z: -5, w: 1.75, d: 2.9, floors: 8, wall: M.lime, style: "strip", kind: "none", label: "Barber: no website" },
  { x: -5.95, z: -0.1, w: 1.8, d: 3, floors: 4, wall: M.buff, style: "sash", kind: "ok", label: "Bakery: no image text" },
  { x: -4.1, z: -0.2, w: 1.7, d: 2.7, floors: 3, wall: M.red, style: "house", kind: "none", label: "" },
  { x: 4.1, z: -0.2, w: 1.7, d: 2.7, floors: 4, wall: M.brown, style: "sash", kind: "ok", label: "" },
  { x: 5.95, z: -0.1, w: 1.75, d: 2.9, floors: 3, wall: M.pale, style: "house", kind: "unchecked", label: "Salon: no response" },
  { x: -5.6, z: 5, w: 2.1, d: 2.3, floors: 2, wall: M.brown, style: "house", kind: "ok", label: "" },
  { x: -0.7, z: 5.2, w: 2.1, d: 2, floors: 2, wall: M.concrete, style: "strip", kind: "none", label: "Garage: no website" },
  { x: 5.4, z: 4.9, w: 2.1, d: 2.3, floors: 2, wall: M.red, style: "house", kind: "ok", label: "" },
];
const FLOOR = 0.58, SHOP = 0.82;
const tall = (l: Lot) => SHOP + (l.floors - 1) * FLOOR + 0.12;

/** One window with its surround, on the front or on a side wall. */
function sash(k: Kit, u: number, y: number, w: number, h: number, wall: number, side: 0 | 1 | -1, full: boolean) {
  const put = (bw: number, bh: number, bd: number, m: Mat, du: number, dy: number, out: number) =>
    side ? k.box(bd, bh, bw, m, side * (wall + out), y + dy, u + du) : k.box(bw, bh, bd, m, u + du, y + dy, wall + out);
  put(w, h, 0.02, pane(), 0, 0, 0);
  put(w + 0.09, 0.045, 0.1, M.trim, 0, -h / 2 - 0.02, 0.02);
  put(w + 0.07, 0.055, 0.06, M.trim, 0, h / 2 + 0.025, 0.01);
  put(w, 0.018, 0.035, M.frame, 0, 0.02, 0.005);
  if (full) { put(0.02, h, 0.05, M.frame, -w / 2, 0, 0.005); put(0.02, h, 0.05, M.frame, w / 2, 0, 0.005); }
}

function shopfront(k: Kit, w: number, front: number, m: Mat) {
  k.box(w - 0.12, SHOP - 0.2, 0.03, PANES[0], 0, (SHOP - 0.2) / 2 + 0.06, front);
  k.box(w - 0.04, 0.12, 0.06, m, 0, 0.06, front); k.box(w, 0.15, 0.1, m, 0, SHOP - 0.09, front + 0.01); k.box(w + 0.04, 0.03, 0.16, m, 0, SHOP, front + 0.02);
  const bays = Math.round(w / 0.45);
  for (let i = 0; i <= bays; i++) k.box(i % bays ? 0.028 : 0.07, SHOP - 0.1, 0.07, m, -w / 2 + 0.05 + ((w - 0.1) * i) / bays, (SHOP - 0.1) / 2, front);
}

function building(k: Kit, l: Lot) {
  k.at.makeTranslation(l.x, 0.12, l.z);
  const { w, d } = l, h = tall(l), front = d / 2;
  k.box(w, h, d, l.wall, 0, h / 2);
  shopfront(k, w, front, l.style === "strip" ? M.frame : rand() < 0.5 ? M.shopfront : M.dark);
  for (let f = 1; f < l.floors; f++) {
    const y = SHOP + (f - 0.5) * FLOOR + 0.02;
    if (l.style === "strip") {
      for (const [bw, side] of [[w, 0], [d, 1], [d, -1]] as const) {
        const n = Math.round(bw / 0.3), s = (bw - 0.16) / n, at = side ? w / 2 : front;
        for (let i = 0; i < n; i++) {
          const u = -bw / 2 + 0.08 + s * (i + 0.5);
          if (side) { k.box(0.02, 0.36, s, pane(), side * at, y, u); k.box(0.05, 0.36, 0.022, M.frame, side * at, y, u - s / 2); }
          else { k.box(s, 0.36, 0.02, pane(), u, y, at); k.box(0.022, 0.36, 0.05, M.frame, u - s / 2, y, at); }
        }
      }
      k.box(w + 0.07, 0.04, d + 0.07, M.trim, 0, y - 0.2);
    } else {
      const n = 4, m = 5;
      for (let i = 0; i < n; i++) sash(k, -w / 2 + (w * (i + 0.5)) / n, y, 0.21, 0.35, front, 0, true);
      for (let i = 0; i < m; i++) for (const s of [1, -1] as const) sash(k, -d / 2 + (d * (i + 0.5)) / m, y, 0.21, 0.35, w / 2, s, false);
    }
  }
  if (l.style === "house") {
    const rise = w * 0.38, r = new THREE.Shape([new THREE.Vector2(-w / 2, 0), new THREE.Vector2(w / 2, 0), new THREE.Vector2(0, rise)]);
    k.add(new THREE.ExtrudeGeometry(r, { depth: d, bevelEnabled: false }), l.wall, 0, h, -d / 2);
    const len = Math.hypot(w / 2, rise) + 0.12, a = Math.atan2(rise, w / 2);
    for (const s of [-1, 1]) k.box(len, 0.06, d + 0.16, M.slate, s * (w / 4 + 0.03), h + rise / 2 + 0.01, 0, 0, 0, -s * a);
    k.box(0.26, 0.6, 0.34, l.wall, w * 0.28, h + rise * 0.85, -d * 0.25); k.box(0.3, 0.05, 0.38, M.trim, w * 0.28, h + rise * 0.85 + 0.3, -d * 0.25);
    for (const z of [-0.07, 0.07]) k.tube(0.045, 0.055, 0.14, M.red, w * 0.28, h + rise * 0.85 + 0.38, -d * 0.25 + z, 12);
    return;
  }
  // Flat roof: gravel behind a parapet, with the things that really are up there.
  k.box(w + 0.1, 0.07, d + 0.1, M.trim, 0, h - 0.1); k.box(w - 0.1, 0.04, d - 0.1, M.gravel, 0, h + 0.01);
  for (const s of [-1, 1]) { k.box(w, 0.16, 0.08, l.wall, 0, h + 0.08, s * (d / 2 - 0.04)); k.box(0.08, 0.16, d, l.wall, s * (w / 2 - 0.04), h + 0.08); k.box(w + 0.04, 0.03, 0.12, M.trim, 0, h + 0.17, s * (d / 2 - 0.04)); k.box(0.12, 0.03, d + 0.04, M.trim, s * (w / 2 - 0.04), h + 0.17); }
  k.box(w * 0.42, 0.42, 0.6, l.wall, -w * 0.16, h + 0.22, -d * 0.22); k.box(w * 0.46, 0.04, 0.66, M.trim, -w * 0.16, h + 0.44, -d * 0.22);
  for (const z of [0.15, 0.6]) { k.box(0.36, 0.2, 0.32, M.steel, w * 0.2, h + 0.15, z * d * 0.45); k.tube(0.11, 0.11, 0.03, M.dark, w * 0.2, h + 0.26, z * d * 0.45); }
  k.tube(0.03, 0.03, 0.34, M.steel, -w * 0.3, h + 0.18, d * 0.3, 10);
}

function tree(k: Kit, x: number, z: number, s: number) {
  k.at.makeTranslation(x, 0.08, z);
  k.tube(0.035 * s, 0.06 * s, 0.7 * s, M.bark, 0, 0.35 * s, 0, 8);
  for (let i = 0; i < 13; i++) {
    const a = i * 2.4, up = i / 12, r = (0.25 - Math.abs(up - 0.4) * 0.2) * s, out = 0.31 * s * Math.sin(Math.PI * (0.2 + up * 0.75));
    const g = new THREE.IcosahedronGeometry(r, 2), p = g.attributes.position, nor = g.attributes.normal;
    for (let j = 0; j < p.count; j++) {
      const px = p.getX(j), py = p.getY(j), pz = p.getZ(j), n = 1 + 0.3 * Math.sin(px * 31 / s + i) * Math.sin(py * 27 / s + a) + 0.24 * Math.sin(pz * 53 / s + py * 41 / s);
      p.setXYZ(j, px * n, py * n * 0.86, pz * n);
      // Lit as one soft crown, not as separate facets.
      const leaf = (q: number) => 0.75 * Math.sin((q * 97) / s + i * 2);
      const nx = px / r + Math.cos(a) * 0.5 + leaf(py + pz), ny = py / r + (up - 0.35) * 1.2 + leaf(px - pz), nz = pz / r + Math.sin(a) * 0.5 + leaf(px + py), len = Math.hypot(nx, ny, nz);
      nor.setXYZ(j, nx / len, ny / len, nz / len);
    }
    k.add(g, i % 3 ? M.leaf : M.leaf2, Math.cos(a) * out, (0.66 + up * 0.72) * s, Math.sin(a) * out);
  }
}

const FLORIST = { w: 2.7, d: 2.3, h: 2.16, z: -0.2 };
/** The shop everything is about, on the middle block. */
function florist(k: Kit) {
  const { w, d, h, z } = FLORIST, front = d / 2;
  k.at.makeTranslation(0, 0.12, z);
  k.box(w, h, d, M.pale, 0, h / 2);
  k.box(w - 0.1, 0.98, 0.03, PANES[1], 0, 0.56, front);
  k.box(w, 0.16, 0.07, M.shopfront, 0, 0.08, front + 0.01); k.box(w + 0.02, 0.24, 0.12, M.shopfront, 0, 1.17, front + 0.02); k.box(w + 0.08, 0.04, 0.2, M.shopfront, 0, 1.31, front + 0.04);
  for (const x of [-w / 2 + 0.06, -0.62, 0.02, 0.5, 1.02, w / 2 - 0.06]) k.box(Math.abs(x) > 1.2 ? 0.12 : 0.045, 1.1, 0.09, M.shopfront, x, 0.56, front + 0.01);
  k.box(w - 0.2, 0.03, 0.06, M.shopfront, 0, 0.86, front + 0.01); k.box(0.5, 0.36, 0.06, M.shopfront, 0.76, 0.2, front + 0.02); k.tube(0.012, 0.012, 0.16, M.steel, 0.57, 0.52, front + 0.09, 8);
  k.box(w - 0.1, 0.02, 0.74, M.canvas, 0, 1.18, front + 0.4, 0.38); k.box(w - 0.1, 0.1, 0.015, M.canvas, 0, 1.0, front + 0.74);
  for (let i = 0; i < 5; i++) sash(k, -w / 2 + (w * (i + 0.5)) / 5, 1.72, 0.26, 0.44, front, 0, true);
  for (const s of [1, -1] as const) for (let i = 0; i < 4; i++) for (const y of [0.72, 1.72]) sash(k, -d / 2 + (d * (i + 0.5)) / 4, y, 0.24, 0.42, w / 2, s, false);
  k.box(w + 0.12, 0.09, d + 0.12, M.trim, 0, h - 0.03); k.box(w - 0.1, 0.04, d - 0.1, M.gravel, 0, h + 0.03);
  for (const s of [-1, 1]) { k.box(w, 0.18, 0.09, M.pale, 0, h + 0.1, s * (d / 2 - 0.045)); k.box(0.09, 0.18, d, M.pale, s * (w / 2 - 0.045), h + 0.1); k.box(w + 0.04, 0.03, 0.13, M.trim, 0, h + 0.2, s * (d / 2 - 0.045)); k.box(0.13, 0.03, d + 0.04, M.trim, s * (w / 2 - 0.045), h + 0.2); }
  k.box(0.5, 0.24, 0.4, M.steel, -0.6, h + 0.16, -0.4); k.tube(0.14, 0.14, 0.03, M.dark, -0.6, h + 0.29, -0.4);
  // Buckets of cut flowers in quiet, natural colours.
  const bloom: Mat[] = [["#d9cfc4", LEAF], ["#b98a8f", LEAF], ["#e3dcd0", LEAF], ["#a5677a", LEAF], ["#cdb48f", LEAF]];
  for (let i = 0; i < 9; i++) {
    const x = -1.22 + i * 0.2 + (i > 7 ? 0.8 : 0), at = front + 0.24 + (i % 2) * 0.2;
    k.tube(0.075, 0.058, 0.17, i % 3 ? M.steel : M.pot, x, 0.085, at, 14);
    for (let j = 0; j < 7; j++) { const a = j * 2.4, r = 0.03 + 0.011 * j; k.add(new THREE.IcosahedronGeometry(j % 2 ? 0.034 : 0.04, 1), j % 2 ? M.leaf2 : bloom[(i + (j >> 1)) % 5], x + Math.cos(a) * r, 0.22 + ((j * 5) % 7) * 0.014, at + Math.sin(a) * r); }
  }
}

/** Soft dark areas on the ground around every building, painted once. */
function groundShade() {
  const n = 1024, el = document.createElement("canvas"); el.width = el.height = n;
  const c = el.getContext("2d")!, u = n / 20;
  c.fillStyle = "#fff"; c.fillRect(0, 0, n, n);
  for (const [blur, alpha] of [[46, 0.5], [14, 0.45]]) {
    c.shadowColor = `rgb(0 0 0 / ${alpha})`; c.shadowBlur = blur; c.shadowOffsetX = n * 2; c.fillStyle = "#000";
    for (const l of [...LOTS, { x: 0, z: FLORIST.z, w: FLORIST.w, d: FLORIST.d }]) c.fillRect((l.x - l.w / 2 + 10) * u - n * 2, (l.z - l.d / 2 + 10) * u, l.w * u, l.d * u);
  }
  const t = new THREE.CanvasTexture(el); t.flipY = false;
  return t;
}

export function buildTown() {
  seed = 7;
  const k = new Kit(), group = new THREE.Group(), ground = groundShade();
  const real = surface(new THREE.MeshStandardMaterial({ vertexColors: true, shadowSide: THREE.FrontSide }), ground, true);
  const plaster = surface(new THREE.MeshStandardMaterial({ color: "#d5d2cd", shadowSide: THREE.FrontSide }), ground, false);
  k.tube(9.95, 9.95, 0.12, M.grass, 0, -0.06, 0, 128); k.tube(10.12, 10.12, 0.5, M.wood, 0, -0.29, 0, 128);
  for (const s of [-2.5, 2.5]) {
    k.box(1.2, 0.04, 19.1, M.road, s, 0.01); k.box(19.1, 0.034, 1.2, M.road, 0, 0.01, s);
    for (let q = -9; q <= 9; q += 0.62) {
      if (Math.abs(Math.abs(q) - 2.5) < 0.95) continue;
      k.box(0.03, 0.01, 0.26, M.line, s, 0.032, q); k.box(0.26, 0.01, 0.03, M.line, q, 0.03, s);
    }
    for (let i = 0; i < 7; i++) for (const e of [-1.66, 1.66]) { k.box(0.075, 0.01, 0.32, M.line, s - 0.45 + i * 0.15, 0.033, e); k.box(0.32, 0.01, 0.075, M.line, e, 0.031, s - 0.45 + i * 0.15); }
  }
  for (const x of [-5, 0, 5]) for (const z of [-5, 0, 5]) { k.box(3.76, 0.1, 3.76, M.kerb, x, 0.03, z); k.box(3.66, 0.02, 3.66, M.paving, x, 0.085, z); }
  LOTS.forEach((l) => building(k, l));
  florist(k);
  for (const [x, z, s] of [[-8.6, 0.9, 1.2], [-8.4, -0.9, 0.95], [-7.6, -4.4, 0.9], [8.6, 0.6, 1.15], [8.3, -1, 0.9], [1, 5.9, 0.85], [1.2, 4.5, 1], [-3.8, 4.2, 0.8], [-3.8, 5.8, 0.9],
    [3.7, 5.8, 0.8], [1.6, -1.6, 0.7], [-1.62, -1.6, 0.65], [0.4, 8.6, 1.2], [-0.8, 8.8, 0.95], [4.6, 7.6, 0.9], [-4.4, 7.8, 1], [-7.5, 5, 1], [7.5, 5, 1.05], [1.6, 1.5, 0.6], [-1.65, 1.55, 0.55]]) tree(k, x, z, s);
  // Street lamps
  for (const [x, z] of [[1.72, 1.72], [-1.72, 1.72], [-3.28, 1.72], [3.28, 1.72], [3.28, -1.72], [-3.28, -1.72], [-1.72, 3.28], [1.72, 3.28]]) {
    k.at.makeTranslation(x, 0.09, z); k.tube(0.013, 0.02, 1, M.dark, 0, 0.5, 0, 8); k.box(0.2, 0.016, 0.035, M.dark, x > 0 ? 0.08 : -0.08, 1, 0);
  }
  const model = k.mesh(real, true); group.add(model);

  // Lettering over the shop door.
  const name = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.17), new THREE.MeshBasicMaterial({ transparent: true, map: paint(300, 34, 3, (c, w) => { c.textAlign = "center"; text(c, "Flower Shop", w / 2, 26, 27, "#e9e3d6", 500, HEAD); }) }));
  name.position.set(0, 1.3, FLORIST.z + FLORIST.d / 2 + 0.085); name.layers.set(INSIDE); group.add(name);

  const cars = ["#d9d9d6", "#3b3e42", "#8b8f93"].map((c) => {
    const q = new Kit(), paintwork: Mat = [c, PAINT];
    const side = (pts: [number, number][], width: number, m: Mat) => q.add(new THREE.ExtrudeGeometry(new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y))), { depth: width, bevelEnabled: true, bevelSize: 0.012, bevelThickness: 0.02, bevelSegments: 2 }), m, width / 2, 0, 0, 0, -Math.PI / 2);
    side([[-0.42, 0.08], [0.42, 0.08], [0.43, 0.17], [0.38, 0.21], [0.2, 0.225], [-0.36, 0.23], [-0.43, 0.2]], 0.3, paintwork);
    side([[-0.33, 0.225], [0.2, 0.22], [0.07, 0.325], [-0.2, 0.33]], 0.25, PANES[3]);
    side([[-0.2, 0.33], [0.06, 0.325], [0.04, 0.338], [-0.18, 0.342]], 0.24, paintwork);
    for (const x of [-0.15, 0.15]) for (const z of [-0.26, 0.26]) q.add(new THREE.CylinderGeometry(0.075, 0.075, 0.06, 20), M.dark, x, 0.075, z, 0, 0, Math.PI / 2);
    const m = q.mesh(real); group.add(m); return m;
  });

  // Map pins: a glossy head on a steel needle. Only the accent colour means "no website".
  const pins: THREE.Group[] = [], signs: THREE.Sprite[] = [];
  const needle = new THREE.MeshStandardMaterial({ color: "#b9bcbf", metalness: 0.9, roughness: 0.25 });
  const heads = { none: new THREE.MeshStandardMaterial({ color: ACCENT, roughness: 0.18 }), ok: new THREE.MeshStandardMaterial({ color: "#33373b", roughness: 0.18 }), unchecked: new THREE.MeshStandardMaterial({ color: "#b4b2ad", roughness: 0.18 }) };
  const ball = new THREE.SphereGeometry(0.2, 32, 24), stick = new THREE.CylinderGeometry(0.022, 0.012, 1, 10);
  const all = [...LOTS.map((l) => ({ ...l, y: tall(l) + (l.style === "house" ? l.w * 0.38 : 0.12) })), { x: 0, z: FLORIST.z, y: FLORIST.h + 0.12, kind: "ok" as Kind, label: "Florist: title is “Home”" }];
  for (const l of all) {
    const pin = new THREE.Group(), head = new THREE.Mesh(ball, heads[l.kind]), rod = new THREE.Mesh(stick, needle);
    head.position.y = 1.1; rod.position.y = 0.5; pin.add(rod, head); pin.position.set(l.x, l.y, l.z); pin.userData.y = l.y;
    pin.traverse((o) => { o.layers.set(BOTH); o.castShadow = true; });
    pins.push(pin); group.add(pin);
    if (l.label) { const s = sign(l.label, l.kind); s.position.set(l.x, l.y + 0.7, l.z); s.userData.y = l.y; signs.push(s); group.add(s); }
  }

  // The model stands on a studio table: a soft shadow under it.
  const table = new THREE.Mesh(new THREE.PlaneGeometry(34, 34), new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, toneMapped: false, map: paint(256, 256, 2, (c) => {
    const g = c.createRadialGradient(132, 134, 60, 132, 134, 122); g.addColorStop(0, "rgb(40 34 28 / 0.55)"); g.addColorStop(0.18, "rgb(40 34 28 / 0.34)"); g.addColorStop(0.5, "rgb(40 34 28 / 0.1)"); g.addColorStop(1, "rgb(40 34 28 / 0)");
    c.fillStyle = g; c.fillRect(0, 0, 256, 256);
  }) }));
  table.rotation.x = -Math.PI / 2; table.position.y = -0.56; table.layers.set(BOTH); table.renderOrder = -1; group.add(table);
  return { group, cars, pins, signs, plaster, ground };
}

/* ---------- Drawing on textures ---------- */

type Draw = (c: CanvasRenderingContext2D, w: number, h: number) => void;
function paint(w: number, h: number, scale: number, draw: Draw) {
  const el = document.createElement("canvas");
  el.width = Math.round(w * scale); el.height = Math.round(h * scale);
  const c = el.getContext("2d")!;
  c.scale(scale, scale);
  draw(c, w, h);
  const t = new THREE.CanvasTexture(el);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}
const round = (c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number | number[], fill: string) => {
  c.fillStyle = fill; c.beginPath(); c.roundRect(x, y, w, h, r); c.fill();
};
const text = (c: CanvasRenderingContext2D, s: string, x: number, y: number, size: number, color = INK, weight = 500, font = BODY) => {
  c.font = `${weight} ${size}px ${font}`; c.fillStyle = color; c.fillText(s, x, y);
};

function sign(label: string, kind: Kind) {
  const probe = document.createElement("canvas").getContext("2d")!;
  probe.font = `550 28px ${BODY}`;
  const w = probe.measureText(label).width + 58, h = 50;
  const map = paint(w, h, 2, (c) => {
    round(c, 0, 0, w, h, 10, "#ffffff");
    c.beginPath(); c.arc(23, 25, 6.5, 0, 7);
    if (kind === "unchecked") { c.strokeStyle = GREY; c.lineWidth = 2.5; c.stroke(); } else { c.fillStyle = kind === "none" ? ACCENT : INK; c.fill(); }
    text(c, label, 40, 34.5, 28, INK, 550);
  });
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map, depthTest: false, transparent: true }));
  s.scale.set(w * 0.0155, h * 0.0155, 1); s.layers.set(INSIDE); s.renderOrder = 5;
  return s;
}

/* ---------- The shop's website, and the message on its back ---------- */

const LETTER = [
  ["Hello,", false], ["I looked at your flower shop’s website.", false], ["Its title is just “Home”, so people", true], ["searching may not see your name.", false],
  ["Two of your three pictures have no", true], ["description, and the page is hard to", false], ["read on a phone.", true], ["Would you like to see what I’d change?", false],
] as const;
const letter = (real: boolean): Draw => (c, w, h) => {
  round(c, 0, 0, w, h, 6, PAPER);
  c.font = `500 21px ${BODY}`;
  LETTER.forEach(([s, fact], i) => {
    const y = 56 + i * 36, tw = c.measureText(s).width;
    if (real) { text(c, s, 40, y, 21); if (fact) round(c, 40, y + 6, tw, 2.5, 1, ACCENT); }
    else round(c, 40, y - 11, tw, 7, 2, "#d8d5cf");
  });
};
const flag = (c: CanvasRenderingContext2D, w: number, h: number, r: number) => { c.strokeStyle = ACCENT; c.lineWidth = 3; c.beginPath(); c.roundRect(1.5, 1.5, w - 3, h - 3, r); c.stroke(); };

export interface Slab { group: THREE.Group; lift: number }

/** `photo` is a picture of the shop, taken inside the scene itself. */
export function buildSite(photo: HTMLCanvasElement) {
  /** Fills a box with part of the photo: centre x, centre y and how much of its width to use, from 0 to 1. */
  const picture = (c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number, cx = 0.5, cy = 0.5, part = 1) => {
    const sw = photo.width * part, sh = Math.min(photo.height, (sw * h) / w);
    c.save(); c.beginPath(); c.roundRect(x, y, w, h, r); c.clip();
    c.drawImage(photo, Math.max(0, Math.min(photo.width - sw, cx * photo.width - sw / 2)), Math.max(0, Math.min(photo.height - sh, cy * photo.height - sh / 2)), sw, sh, x, y, w, h);
    c.restore();
  };
  const page: Draw = (c, w, h) => {
    round(c, 0, 0, w, h, 8, PAPER); round(c, 0, 0, w, 48, [8, 8, 0, 0], "#e4e2de");
    for (let i = 0; i < 3; i++) { c.fillStyle = "#bcb9b3"; c.beginPath(); c.arc(20 + i * 17, 24, 5, 0, 7); c.fill(); }
    round(c, 250, 13, 226, 22, 11, "#f4f3f0"); text(c, "flowershop.example", 264, 28.5, 12, GREY);
    [[0.3, 0.76, 0.36], [0.74, 0.44, 0.42], [0.45, 0.24, 0.42]].forEach(([x, y, p], i) => picture(c, 22 + i * 155, 284, 145, 58, 3, x, y, p));
  };
  const words: Draw = (c, w, h) => {
    round(c, 0, 0, w, h, 5, "#ffffff"); text(c, "Fresh flowers,", 18, 46, 27, INK, 600, HEAD); text(c, "every morning", 18, 77, 27, INK, 600, HEAD);
    text(c, "Hand-tied bouquets, cut the same", 18, 105, 12.5, GREY); text(c, "day and wrapped while you wait.", 18, 122, 12.5, GREY); round(c, 18, 138, 88, 28, 4, INK); text(c, "Order today", 29, 156, 12, "#fff", 550);
  };
  const shot: Draw = (c, w, h) => picture(c, 0, 0, w, h, 5);
  const phone: Draw = (c, w, h) => {
    round(c, 0, 0, w, h, 13, "#1b1c1e"); round(c, 4, 4, w - 8, h - 8, 10, PAPER); round(c, w / 2 - 10, 8, 20, 5, 2.5, "#1b1c1e");
    // A desktop page squeezed into a phone: everything is there and nothing can be read.
    c.save(); c.translate(6, 19); c.scale((w - 12) / 500, (w - 12) / 500); page(c, 500, 360); c.save(); c.translate(20, 66); words(c, 236, 184); c.restore(); c.translate(270, 66); shot(c, 200, 184); c.restore();
  };

  const root = new THREE.Group(), slabs: Slab[] = [], anchors: Record<string, THREE.Object3D> = {};
  const face = (w: number, h: number, draw: Draw, layer: number, z: number, scale = 3) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w / 100, h / 100), new THREE.MeshBasicMaterial({ map: paint(w, h, scale, draw), transparent: true, toneMapped: false }));
    m.position.z = z; m.layers.set(layer); return m;
  };
  /** A card with rounded corners that match the picture on its front. */
  const card = (w: number, h: number, t: number, r: number) => {
    const s = new THREE.Shape(), x = w / 2, y = h / 2;
    s.moveTo(-x + r, -y); s.lineTo(x - r, -y); s.absarc(x - r, -y + r, r, -Math.PI / 2, 0); s.lineTo(x, y - r); s.absarc(x - r, y - r, r, 0, Math.PI / 2);
    s.lineTo(-x + r, y); s.absarc(-x + r, y - r, r, Math.PI / 2, Math.PI); s.lineTo(-x, -y + r); s.absarc(-x + r, -y + r, r, Math.PI, Math.PI * 1.5);
    return new THREE.ExtrudeGeometry(s, { depth: t, bevelEnabled: false, curveSegments: 10 }).translate(0, 0, -t / 2);
  };
  const slab = (w: number, h: number, x: number, y: number, lift: number, corner: number, plain: Draw, seen: Draw, edge = "#f4f2ee", name = "") => {
    const g = new THREE.Group(), t = 0.05;
    const body = new THREE.Mesh(card(w / 100, h / 100, t, corner / 100), new THREE.MeshStandardMaterial({ color: edge, roughness: 0.6 }));
    body.castShadow = body.receiveShadow = true; body.layers.set(BOTH);
    g.add(body, face(w, h, plain, OUTSIDE, t / 2 + 0.004), face(w, h, seen, INSIDE, t / 2 + 0.004));
    // A soft shadow on the page behind each raised part.
    if (lift) {
      const s = new THREE.Mesh(new THREE.PlaneGeometry(w / 100 + 0.7, h / 100 + 0.7), new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, toneMapped: false, map: paint(w + 70, h + 70, 0.5, (c) => {
        c.shadowColor = "rgb(20 18 15 / 0.4)"; c.shadowBlur = 14; c.shadowOffsetX = 2000; c.fillStyle = "#000"; c.fillRect(35 - 4000, 35, w, h);
      }) }));
      s.position.set(0.07, -0.12, -0.05); s.layers.set(BOTH); s.renderOrder = 1; g.add(s); g.userData.shade = s;
    }
    g.position.set(x, y, 0); root.add(g); slabs.push({ group: g, lift });
    if (name) { anchors[name] = new THREE.Object3D(); g.add(anchors[name]); }
    return g;
  };
  const W = 500, H = 360;
  const base = slab(W, H, 0, 0, 0, 8, page, page);
  const back = (d: Draw, layer: number) => { const f = face(W, H, d, layer, -0.03); f.rotation.y = Math.PI; base.add(f); };
  back(letter(false), OUTSIDE); back(letter(true), INSIDE);
  anchors.letter = new THREE.Object3D(); base.add(anchors.letter);

  slab(150, 36, -0.98, 1.56, 0.4, 5, (c, w, h) => { round(c, 0, 0, w, h, 5, "#ffffff"); round(c, 13, h / 2 - 6, 12, 12, 3, "#c9c6c0"); text(c, "Home", 34, h / 2 + 5.5, 16); },
    (c, w, h) => { round(c, 0, 0, w, h, 5, "#ffffff"); text(c, "“Home”", 11, 17, 14, ACCENT, 650); text(c, "4 characters", 11, 29.5, 10.5, INK); flag(c, w, h, 4); }, undefined, "title");
  slab(236, 184, -1.12, 0.16, 0.65, 5, words, words);
  slab(200, 184, 1.24, 0.16, 1.0, 5, shot, (c, w, h) => {
    shot(c, w, h); round(c, 0, 0, w, h, 5, "rgb(255 255 255 / 0.82)");
    text(c, "alt text", 24, 88, 15, GREY); text(c, "No description", 24, 114, 21, ACCENT, 650); flag(c, w, h, 4);
  }, undefined, "image");
  slab(92, 184, 1.75, -0.72, 1.7, 13, phone, (c, w, h) => {
    phone(c, w, h); text(c, "Too small to", 13, 112, 11.5, ACCENT, 650); text(c, "read on a", 13, 127, 11.5, ACCENT, 650); text(c, "phone", 13, 142, 11.5, ACCENT, 650);
    c.strokeStyle = ACCENT; c.lineWidth = 1.5; c.strokeRect(5.5, 18.5, w - 11, 61);
  }, "#1b1c1e", "phone");
  return { root, slabs, anchors };
}

/* ---------- The lens ---------- */

export function buildLens(env: THREE.Texture) {
  const group = new THREE.Group();
  const uniforms = { map: { value: null as THREE.Texture | null }, res: { value: new THREE.Vector2() }, center: { value: new THREE.Vector2(0.5, 0.5) }, zoom: { value: 1.35 }, bend: { value: 1 } };
  const glass = new THREE.Mesh(new THREE.CircleGeometry(1, 128), new THREE.ShaderMaterial({
    uniforms, transparent: true,
    vertexShader: "varying vec2 p; void main(){ p = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    // Samples the real-material drawing: enlarged in the middle, squeezed at the edge, with faint colour fringes like real glass.
    fragmentShader: `
      uniform sampler2D map; uniform vec2 res, center; uniform float zoom, bend; varying vec2 p;
      void main(){
        float r = length(p), edge = pow(r, 7.0) * bend;
        vec2 d = gl_FragCoord.xy / res - center;
        vec2 uv = center + d / mix(zoom, zoom * 0.66, edge);
        vec2 split = d * 0.01 * edge;
        vec3 c = vec3(texture2D(map, uv + split).r, texture2D(map, uv).g, texture2D(map, uv - split).b);
        float sheen = smoothstep(0.5, -0.9, dot(p, normalize(vec2(1.0, -1.3)))) * smoothstep(1.02, 0.55, length(p - vec2(-0.28, 0.32)));
        c += vec3(1.0, 0.99, 0.97) * (sheen * 0.05 + smoothstep(0.05, 0.0, abs(r - 0.955)) * smoothstep(0.2, 1.0, dot(p, normalize(vec2(-1.0, 1.2)))) * 0.35) * bend;
        c *= 1.0 - 0.42 * smoothstep(0.8, 1.0, r) * bend;
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  const steel = new THREE.MeshStandardMaterial({ color: "#c4c6c8", metalness: 1, roughness: 0.16, envMap: env, envMapIntensity: 1.15 });
  const lacquer = new THREE.MeshPhysicalMaterial({ color: "#1a1213", roughness: 0.4, clearcoat: 0.8, clearcoatRoughness: 0.12, envMap: env, envMapIntensity: 0.8 });
  // A turned profile: a flat steel band with rolled edges.
  const ring = [[1.0, -0.075], [1.03, -0.092], [1.062, -0.08], [1.07, -0.06], [1.07, 0.06], [1.062, 0.08], [1.03, 0.092], [1.0, 0.075], [0.99, 0.05], [0.99, -0.05], [1.0, -0.075]];
  const rim = new THREE.Mesh(new THREE.LatheGeometry(ring.map(([x, y]) => new THREE.Vector2(x, y)), 160), steel);
  rim.rotation.x = Math.PI / 2;
  const handle = new THREE.Group();
  const turned = (pts: [number, number][], m: THREE.Material) => handle.add(new THREE.Mesh(new THREE.LatheGeometry(new THREE.SplineCurve(pts.map(([x, y]) => new THREE.Vector2(x, y))).getPoints(60), 48), m));
  turned([[0.045, -1.36], [0.048, -1.2], [0.06, -1.1], [0.075, -1.05]], steel);
  turned([[0.092, -1.52], [0.098, -1.46], [0.094, -1.38], [0.07, -1.34], [0.04, -1.32]], steel);
  turned([[0.001, -2.62], [0.07, -2.605], [0.112, -2.52], [0.122, -2.36], [0.108, -2.1], [0.09, -1.8], [0.086, -1.6], [0.088, -1.51]], lacquer);
  handle.rotation.z = Math.PI / 4;
  // The shadow the lens throws on what is behind it.
  const shade = new THREE.Mesh(new THREE.PlaneGeometry(3, 3), new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, toneMapped: false, map: paint(256, 256, 1, (c) => {
    const g = c.createRadialGradient(128, 128, 70, 128, 128, 118); g.addColorStop(0, "rgb(25 21 17 / 0.3)"); g.addColorStop(0.35, "rgb(25 21 17 / 0.13)"); g.addColorStop(1, "rgb(25 21 17 / 0)"); c.fillStyle = g; c.fillRect(0, 0, 256, 256);
  }) }));
  shade.position.set(0.1, -0.16, -0.3); shade.renderOrder = -1;
  group.add(shade, glass, rim, handle);
  group.traverse((o) => o.layers.set(LENS));
  return { group, uniforms };
}
