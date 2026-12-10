/**
 * Port placement for panel drawings (the "real port layout" view).
 *
 * Crowded panels (a 24-channel mixer, a PC's rear I/O) have ports closer together
 * than their markers are wide. This shrinks each crowded marker just enough that
 * markers never overlap, then places each port's name where it fits: below the
 * marker, else above it, else a little smaller, else shortened with "…". A name
 * that still does not fit is left out (the app shows it when the port is hovered)
 * instead of being drawn on top of its neighbours.
 *
 * Pure geometry in CSS pixels, so the schematic and the device editor can share it.
 */

export interface PanelPortBox {
  id: string;
  /** Marker centre, px from the panel's top-left corner. */
  x: number;
  y: number;
  /** Marker size at full scale, px. */
  w: number;
  h: number;
  /** The name to show. */
  text: string;
  /** Higher is placed first (e.g. ports with a cable plugged in). */
  priority?: number;
}

export interface PanelLabelPlacement {
  text: string;
  /** False when the name was shortened with "…". */
  full: boolean;
  /** Font size, px. */
  size: number;
  left: number;
  top: number;
  width: number;
}

export interface PanelPortPlacement {
  /** Marker scale, 1 = full size. */
  scale: number;
  label?: PanelLabelPlacement;
}

export interface PanelLayoutResult {
  ports: Record<string, PanelPortPlacement>;
  /** Names left out because they did not fit anywhere. */
  hidden: number;
  /** Names shown shortened with "…". */
  shortened: number;
  /** Smallest marker scale used. */
  minScale: number;
}

export interface PanelLayoutOptions {
  width: number;
  height: number;
  /** Preferred name size, px. */
  fontPx: number;
  /** Width of `text` in px at font size `px`. */
  measure: (text: string, px: number) => number;
  /** Markers never shrink below this (default 0.45). */
  minScale?: number;
}

/** Line height of a port name, as a multiple of its font size. */
export const PANEL_LABEL_LINE = 1.2;
const MARKER_GAP = 1.5;
const MIN_FONT = 4.5;

interface Rect {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}
const overlaps = (a: Rect, b: Rect) => a.x1 < b.x2 && b.x1 < a.x2 && a.y1 < b.y2 && b.y1 < a.y2;

export function layoutPanelPorts(ports: PanelPortBox[], o: PanelLayoutOptions): PanelLayoutResult {
  const minScale = o.minScale ?? 0.45;
  const n = ports.length;

  // 1. Markers: the largest scale at which a port clears every other port, horizontally or vertically.
  const scale = new Array<number>(n).fill(1);
  for (let i = 0; i < n; i++) {
    const a = ports[i];
    for (let j = i + 1; j < n; j++) {
      const b = ports[j];
      const s = Math.max((Math.abs(a.x - b.x) - MARKER_GAP) / ((a.w + b.w) / 2), (Math.abs(a.y - b.y) - MARKER_GAP) / ((a.h + b.h) / 2));
      if (s < scale[i]) scale[i] = s;
      if (s < scale[j]) scale[j] = s;
    }
  }
  const markers: Rect[] = ports.map((p, i) => {
    const s = (scale[i] = Math.max(minScale, Math.min(1, scale[i])));
    return { x1: p.x - (p.w * s) / 2, y1: p.y - (p.h * s) / 2, x2: p.x + (p.w * s) / 2, y2: p.y + (p.h * s) / 2 };
  });

  // 2. Names, most important first, then top to bottom and left to right.
  const placed: Rect[] = [];
  const free = (r: Rect) => r.y1 >= -0.5 && r.y2 <= o.height + 0.5 && !markers.some((m) => overlaps(r, m)) && !placed.some((l) => overlaps(r, l));
  const tryAt = (i: number, text: string, size: number, below: boolean) => {
    const w = o.measure(text, size);
    if (w > o.width) return undefined;
    const h = size * PANEL_LABEL_LINE;
    const left = Math.max(0, Math.min(o.width - w, ports[i].x - w / 2));
    const top = below ? markers[i].y2 + 1 : markers[i].y1 - 1 - h;
    const rect = { x1: left - 1, y1: top, x2: left + w + 1, y2: top + h };
    return free(rect) ? { rect, left, top, width: w, size } : undefined;
  };
  const place = (i: number, text: string, size: number) => tryAt(i, text, size, true) ?? tryAt(i, text, size, false);

  const sizes = [o.fontPx, o.fontPx * 0.85, o.fontPx * 0.72].filter((s, k) => k === 0 || s >= MIN_FONT);
  const order = ports.map((_, i) => i).sort((a, b) => (ports[b].priority ?? 0) - (ports[a].priority ?? 0) || ports[a].y - ports[b].y || ports[a].x - ports[b].x);
  const out: Record<string, PanelPortPlacement> = {};
  let hidden = 0;
  let shortened = 0;
  for (const i of order) {
    const p = ports[i];
    out[p.id] = { scale: scale[i] };
    const text = p.text.trim();
    if (!text) continue;
    let hit: (ReturnType<typeof tryAt> & { text: string; full: boolean }) | undefined;
    for (const size of sizes) {
      const r = place(i, text, size);
      if (r) {
        hit = { ...r, text, full: true };
        break;
      }
    }
    if (!hit) {
      // Shortened, but only while enough is left to recognise it ("Ch 1…" for "Ch 1 Insert" says nothing).
      const chars = [...text];
      const size = sizes[sizes.length - 1];
      const keep = Math.max(4, Math.ceil(chars.length * 0.6));
      let lo = keep;
      let hi = chars.length - 1;
      while (lo <= hi) {
        const k = (lo + hi) >> 1;
        const kept = chars.slice(0, k).join('').trimEnd();
        const t = `${kept}…`;
        const r = [...kept].length >= keep ? place(i, t, size) : undefined;
        if (r) {
          hit = { ...r, text: t, full: false };
          lo = k + 1;
        } else hi = k - 1;
      }
    }
    if (!hit) {
      hidden++;
      continue;
    }
    if (!hit.full) shortened++;
    placed.push(hit.rect);
    out[p.id].label = { text: hit.text, full: hit.full, size: hit.size, left: hit.left, top: hit.top, width: hit.width };
  }
  return { ports: out, hidden, shortened, minScale: n ? Math.min(...scale) : 1 };
}

export interface PanelFitPort {
  /** Position as a fraction of the panel's width and height (0-1). */
  x: number;
  y: number;
  w: number;
  h: number;
  text: string;
}

/**
 * The narrowest panel width (px, a multiple of 10, between `min` and `max`) at which
 * every port name fits in full and no marker has to shrink much. If no width gets
 * there (two ports drawn on the same spot), the narrowest width that does best.
 */
export function fitPanelWidth(ports: PanelFitPort[], o: { aspect: number; fontPx: number; measure: (text: string, px: number) => number; min: number; max: number }): number {
  let best = { w: o.min, bad: Infinity };
  for (let w = o.min; ; w = Math.min(o.max, w * 1.08)) {
    const width = Math.round(w / 10) * 10;
    const height = width * o.aspect;
    const r = layoutPanelPorts(
      ports.map((p, i) => ({ id: String(i), x: p.x * width, y: p.y * height, w: p.w, h: p.h, text: p.text })),
      { width, height, fontPx: o.fontPx, measure: o.measure },
    );
    const bad = r.hidden * 2 + r.shortened + (r.minScale < 0.75 ? 1 : 0);
    if (bad < best.bad) best = { w: width, bad };
    if (bad === 0 || w >= o.max) return best.w;
  }
}
