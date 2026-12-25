import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import type { Lead } from "./api";
import { GROUPS, groupOf, MarkShape, STATUS_LABEL } from "./ui";

const NICE = [0.001, 0.002, 0.005, 0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10];
const ticks = (lo: number, hi: number) => {
  const step = NICE.find((s) => (hi - lo) / s <= 5) ?? 20, out: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) out.push(v);
  return { out, digits: Math.max(0, -Math.floor(Math.log10(step))) };
};
const deg = (v: number, d: number, pos: string, neg: string) => `${Math.abs(v).toFixed(d)}° ${v >= 0 ? pos : neg}`;

/** Leads at their real coordinates, read from the Google Maps link. Drawn locally: no map service is contacted. */
export default function LeadMap({ leads, active, onActive }: { leads: Lead[]; active: string | null; onActive: (id: string | null) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [{ w, h }, setSize] = useState({ w: 700, h: 340 });
  const go = useNavigate();
  useEffect(() => {
    const o = new ResizeObserver(([e]) => setSize({ w: e.contentRect.width, h: e.contentRect.height }));
    o.observe(box.current!);
    return () => o.disconnect();
  }, []);

  const placed = useMemo(() => leads.filter((l) => l.latitude != null && l.longitude != null), [leads]);
  const view = useMemo(() => {
    if (!placed.length || !w || !h) return null;
    const lats = placed.map((l) => l.latitude!), lons = placed.map((l) => l.longitude!);
    const cy = (Math.min(...lats) + Math.max(...lats)) / 2, cx = (Math.min(...lons) + Math.max(...lons)) / 2;
    const k = Math.max(0.2, Math.cos((cy * Math.PI) / 180)), pad = 46;
    const scale = Math.min((w - pad * 2) / Math.max((Math.max(...lons) - Math.min(...lons)) * k, 0.01),
      (h - pad * 2) / Math.max(Math.max(...lats) - Math.min(...lats), 0.01));
    const x = (lon: number) => w / 2 + (lon - cx) * k * scale, y = (lat: number) => h / 2 - (lat - cy) * scale;
    const lonT = ticks(cx - w / 2 / (k * scale), cx + w / 2 / (k * scale)), latT = ticks(cy - h / 2 / scale, cy + h / 2 / scale);
    const kmPx = scale / 111.32, km = [100, 50, 20, 10, 5, 2, 1, 0.5, 0.2].find((v) => v * kmPx <= 130) ?? 0.1;
    return { x, y, lonT, latT, km, bar: km * kmPx };
  }, [placed, w, h]);

  const hot = placed.find((l) => l.lead_id === active);
  const count = (k: string) => placed.filter((l) => groupOf(l.website_status).key === k).length;
  const pick = (e: React.PointerEvent) => {
    if (!view) return;
    const b = box.current!.getBoundingClientRect(), px = e.clientX - b.left, py = e.clientY - b.top;
    let best: Lead | null = null, d = 22;
    for (const l of placed) {
      const q = Math.hypot(view.x(l.longitude!) - px, view.y(l.latitude!) - py);
      if (q < d) { d = q; best = l; }
    }
    if ((best?.lead_id ?? null) !== active) onActive(best?.lead_id ?? null);
  };

  return (
    <div className="chart" ref={box} onPointerMove={pick} onPointerLeave={() => onActive(null)}
      onClick={() => hot && go(`/app/leads/${hot.lead_id}`)} style={{ cursor: hot ? "pointer" : "default" }}>
      <svg className="plot" role="img" aria-label={`Position of ${placed.length} leads. ${GROUPS.map((g) => `${g.label}: ${count(g.key)}`).join(", ")}. The table below lists the same leads.`}>
        {view && <>
          {view.lonT.out.map((v) => <g key={`x${v}`}><line className="grid" x1={view.x(v)} x2={view.x(v)} y1={0} y2={h} />
            {view.x(v) > 90 && view.x(v) < w - 40 && <text x={view.x(v)} y={16} textAnchor="middle">{deg(v, view.lonT.digits, "E", "W")}</text>}</g>)}
          {view.latT.out.map((v) => <g key={`y${v}`}><line className="grid" y1={view.y(v)} y2={view.y(v)} x1={0} x2={w} />
            {view.y(v) > 34 && view.y(v) < h - 34 && <text x={8} y={view.y(v) - 5}>{deg(v, view.latT.digits, "N", "S")}</text>}</g>)}
          {placed.map((l) => <g key={l.lead_id} transform={`translate(${view.x(l.longitude!)} ${view.y(l.latitude!)})`}>
            {l.lead_id === active && <circle r={13} fill="none" stroke="var(--ink)" strokeWidth={2} />}
            <MarkShape group={groupOf(l.website_status).key} r={5.5} /></g>)}
          <g transform={`translate(${w - view.bar - 18} ${h - 16})`}>
            <path d={`M0 -5V0H${view.bar}V-5`} fill="none" stroke="var(--ink-3)" strokeWidth={1.5} />
            <text x={view.bar / 2} y={-8} textAnchor="middle">{view.km} km</text>
          </g>
        </>}
        {!placed.length && <text x="50%" y="50%" textAnchor="middle" style={{ fontSize: 14 }}>Leads will appear here as they are found</text>}
      </svg>
      {hot && view && (
        <div className={`tip${view.y(hot.latitude!) < 90 ? " below" : ""}`}
          style={{ left: Math.min(Math.max(view.x(hot.longitude!), 125), w - 125), top: view.y(hot.latitude!) }}>
          <b>{hot.business_name}</b>{STATUS_LABEL[hot.website_status]}
        </div>
      )}
    </div>
  );
}
