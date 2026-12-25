import { useEffect, useRef } from "react";

/**
 * A generated survey chart with a lens over it. Outside the lens every business is an identical dot.
 * Inside, the chart is magnified and each dot shows what a website check could find.
 * Both layers are drawn once; moving the lens only copies pixels, so it stays cheap.
 */
type Kind = "none" | "ok" | "unchecked";
const PLACES: [number, number, Kind, string][] = [
  [0.6, 0.27, "none", "Gym: no website"], [0.75, 0.36, "ok", "Dentist: no mobile layout"],
  [0.86, 0.24, "unchecked", "Salon: site did not respond"], [0.71, 0.55, "ok", "Bakery: images lack text"],
  [0.81, 0.63, "none", "Florist: no website"], [0.93, 0.47, "ok", "Clinic: no description"],
  [0.55, 0.5, "ok", "Café: strong"], [0.77, 0.84, "none", "Garage: no website"], [0.92, 0.82, "ok", "Spa: title too long"],
  [0.4, 0.13, "ok", "Studio: strong"], [0.5, 0.87, "unchecked", "Tailor: access refused"], [0.3, 0.92, "none", "Barber: no website"],
];
const ZOOM = 1.32;

function height(x: number, y: number): number {
  const hill = (cx: number, cy: number, s: number, h: number) => h * Math.exp(-((x - cx) ** 2 + (y - cy) ** 2) / (2 * s * s));
  return hill(0.95, 0.38, 0.25, 1) + hill(1.5, 0.75, 0.32, 1.15) + hill(0.2, 0.95, 0.35, 0.8) + hill(1.75, 0.1, 0.25, 0.75)
    + hill(0.3, 0.05, 0.28, 0.6) + 0.07 * Math.sin(x * 7 + y * 3) + 0.05 * Math.sin(y * 11 - x * 4);
}

/** Marching squares: one Path2D per level. */
function contours(w: number, h: number, levels: number[]): Path2D[] {
  const step = 7, cols = Math.ceil(w / step) + 1, rows = Math.ceil(h / step) + 1;
  const z = new Float32Array(cols * rows);
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) z[j * cols + i] = height((i * step) / h, (j * step) / h);
  return levels.map((lv) => {
    const path = new Path2D();
    for (let j = 0; j < rows - 1; j++) for (let i = 0; i < cols - 1; i++) {
      const a = z[j * cols + i], b = z[j * cols + i + 1], c = z[(j + 1) * cols + i + 1], d = z[(j + 1) * cols + i];
      const pts: number[] = [];
      const cut = (p: number, q: number, x0: number, y0: number, x1: number, y1: number) => {
        if (p > lv !== q > lv) { const t = (lv - p) / (q - p); pts.push((i + x0 + (x1 - x0) * t) * step, (j + y0 + (y1 - y0) * t) * step); }
      };
      cut(a, b, 0, 0, 1, 0); cut(b, c, 1, 0, 1, 1); cut(c, d, 1, 1, 0, 1); cut(d, a, 0, 1, 0, 0);
      for (let k = 0; k + 3 < pts.length; k += 4) { path.moveTo(pts[k], pts[k + 1]); path.lineTo(pts[k + 2], pts[k + 3]); }
    }
    return path;
  });
}

export default function LensChart({ start = [0.745, 0.49] as [number, number] }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current!, ctx = canvas.getContext("2d")!, box = canvas.parentElement!;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let w = 0, h = 0, dpr = 1, frame = 0, visible = true, pointer: [number, number] | null = null;
    let pos: [number, number] = [0, 0];
    const flat = document.createElement("canvas"), zoomed = document.createElement("canvas");
    const levels = Array.from({ length: 15 }, (_, i) => 0.1 + i * 0.085);

    // On small screens the lens rests below the text instead of beside it.
    const home = (): [number, number] => (innerWidth < 900 ? [w * 0.68, h * 0.82] : [start[0] * w, start[1] * h]);

    const build = () => {
      dpr = Math.min(devicePixelRatio || 1, 2);
      w = box.clientWidth; h = box.clientHeight;
      if (!w || !h) return;
      const css = getComputedStyle(document.documentElement), v = (n: string) => css.getPropertyValue(n).trim();
      const color = { none: v("--mark"), ok: v("--data"), unchecked: v("--amber") };
      const lines = contours(w, h, levels);
      canvas.width = w * dpr; canvas.height = h * dpr;

      flat.width = canvas.width; flat.height = canvas.height;
      let c = flat.getContext("2d")!;
      c.scale(dpr, dpr);
      c.fillStyle = v("--paper"); c.fillRect(0, 0, w, h);
      c.strokeStyle = v("--tint-2");
      lines.forEach((p, i) => { c.lineWidth = i % 5 === 0 ? 1.5 : 0.8; c.stroke(p); });
      c.fillStyle = v("--line-strong");
      for (const [x, y] of PLACES) { c.beginPath(); c.arc(x * w, y * h, 3.2, 0, 7); c.fill(); }

      const s = dpr * ZOOM;
      zoomed.width = w * s; zoomed.height = h * s;
      c = zoomed.getContext("2d")!;
      c.scale(s, s);
      c.fillStyle = v("--surface"); c.fillRect(0, 0, w, h);
      c.strokeStyle = v("--theme");
      lines.forEach((p, i) => { c.globalAlpha = i % 5 === 0 ? 0.5 : 0.2; c.lineWidth = i % 5 === 0 ? 1 : 0.6; c.stroke(p); });
      c.globalAlpha = 1;
      c.font = `600 10px "Instrument Sans Variable", sans-serif`; c.textBaseline = "middle";
      for (const [x, y, kind, label] of PLACES) {
        const px = x * w, py = y * h, tw = c.measureText(label).width;
        c.fillStyle = color[kind]; c.beginPath();
        if (kind === "none") { c.moveTo(px, py - 6); c.lineTo(px + 6, py); c.lineTo(px, py + 6); c.lineTo(px - 6, py); }
        else if (kind === "unchecked") { c.moveTo(px, py - 5.5); c.lineTo(px + 5.5, py + 4.5); c.lineTo(px - 5.5, py + 4.5); }
        else c.arc(px, py, 4.6, 0, 7);
        c.fill();
        c.fillStyle = v("--surface"); c.fillRect(px - tw / 2 - 3, py + 9, tw + 6, 14);
        c.fillStyle = v("--ink"); c.fillText(label, px - tw / 2, py + 16.2);
      }
      if (!pos[0]) pos = home();
      draw();
    };

    const draw = () => {
      const r = Math.min(196, Math.max(112, w * 0.15)), [x, y] = pos;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(flat, 0, 0);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.save();
      ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.clip();
      ctx.drawImage(zoomed, x - x * ZOOM, y - y * ZOOM, w * ZOOM, h * ZOOM);
      ctx.restore();
      const ink = getComputedStyle(canvas).color;
      ctx.strokeStyle = ink; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.stroke();
      ctx.lineWidth = 9; ctx.lineCap = "round";
      const k = Math.SQRT1_2;
      ctx.beginPath(); ctx.moveTo(x + (r + 7) * k, y + (r + 7) * k); ctx.lineTo(x + (r + 62) * k, y + (r + 62) * k); ctx.stroke();
    };

    const tick = (t: number) => {
      const s = t / 1000;
      const [hx, hy] = home();
      const target = pointer ?? [hx + 0.02 * w * Math.sin(s * 0.31), hy + 0.04 * h * Math.sin(s * 0.47)];
      const ease = pointer ? 0.16 : 0.025, dx = target[0] - pos[0], dy = target[1] - pos[1];
      if (Math.abs(dx) + Math.abs(dy) > 0.15) { pos = [pos[0] + dx * ease, pos[1] + dy * ease]; draw(); }
      frame = visible ? requestAnimationFrame(tick) : 0;
    };
    const move = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      const b = box.getBoundingClientRect();
      pointer = [e.clientX - b.left, e.clientY - b.top];
      if (still) { pos = pointer; draw(); }
    };
    const leave = () => { pointer = null; };
    const seen = new IntersectionObserver(([e]) => {
      visible = e.isIntersecting;
      if (visible && !frame && !still) frame = requestAnimationFrame(tick);
    });
    const size = new ResizeObserver(() => { pos = [0, 0]; build(); });
    const theme = new MutationObserver(build);
    size.observe(box); seen.observe(box);
    theme.observe(document.documentElement, { attributeFilter: ["data-theme"] });
    box.addEventListener("pointermove", move); box.addEventListener("pointerleave", leave);
    document.fonts?.load('600 9px "Instrument Sans Variable"').then(build, () => {});
    return () => {
      cancelAnimationFrame(frame); size.disconnect(); seen.disconnect(); theme.disconnect();
      box.removeEventListener("pointermove", move); box.removeEventListener("pointerleave", leave);
    };
  }, [start[0], start[1]]);
  return <canvas ref={ref} className="lens-canvas" role="img" aria-label="Illustration: a lens over a map, showing which businesses have no website or a weak one" />;
}
