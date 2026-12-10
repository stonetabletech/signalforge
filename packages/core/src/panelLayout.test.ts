import { describe, expect, it } from 'vitest';
import { PANEL_LABEL_LINE, fitPanelWidth, layoutPanelPorts, type PanelPortBox } from './index';

/** Simple stand-in for canvas text measuring: every character is 0.55 em wide. */
const measure = (t: string, px: number) => [...t].length * px * 0.55;

type Box = { x1: number; y1: number; x2: number; y2: number };
const overlaps = (a: Box, b: Box) => a.x1 < b.x2 && b.x1 < a.x2 && a.y1 < b.y2 && b.y1 < a.y2;

/** A mixer-style strip: `cols` channels, each with Mic / Line / Insert stacked. */
function strip(cols: number, width: number, height: number): PanelPortBox[] {
  const out: PanelPortBox[] = [];
  for (let c = 0; c < cols; c++) {
    ['Mic', 'Line', 'Insert'].forEach((kind, r) => {
      out.push({ id: `${c}-${kind}`, x: (0.03 + (c * 0.94) / cols) * width, y: (0.1 + r * 0.05) * height, w: 18, h: 18, text: `Ch ${c + 1} ${kind}` });
    });
  }
  return out;
}

function check(ports: PanelPortBox[], width: number, height: number, fontPx = 8) {
  const r = layoutPanelPorts(ports, { width, height, fontPx, measure });
  const markers = ports.map((p) => {
    const s = r.ports[p.id].scale;
    return { x1: p.x - (p.w * s) / 2, y1: p.y - (p.h * s) / 2, x2: p.x + (p.w * s) / 2, y2: p.y + (p.h * s) / 2 };
  });
  const labels = ports.flatMap((p) => {
    const l = r.ports[p.id].label;
    return l ? [{ x1: l.left, y1: l.top, x2: l.left + l.width, y2: l.top + l.size * PANEL_LABEL_LINE }] : [];
  });
  return { r, markers, labels };
}

describe('panel port layout', () => {
  it('leaves roomy panels alone', () => {
    const ports: PanelPortBox[] = [
      { id: 'a', x: 60, y: 40, w: 16, h: 16, text: 'Input' },
      { id: 'b', x: 200, y: 40, w: 16, h: 16, text: 'Output' },
    ];
    const { r } = check(ports, 380, 100);
    expect(r.ports.a.scale).toBe(1);
    expect(r.ports.b.scale).toBe(1);
    expect(r.hidden + r.shortened).toBe(0);
    expect(r.ports.a.label).toMatchObject({ text: 'Input', full: true, size: 8 });
  });

  it('never overlaps markers or names on a crowded mixer', () => {
    const W = 380;
    const H = 380 * 0.72;
    const ports = strip(24, W, H);
    const { r, markers, labels } = check(ports, W, H);
    for (let i = 0; i < markers.length; i++) for (let j = i + 1; j < markers.length; j++) expect(overlaps(markers[i], markers[j])).toBe(false);
    for (let i = 0; i < labels.length; i++) {
      for (let j = i + 1; j < labels.length; j++) expect(overlaps(labels[i], labels[j])).toBe(false);
      for (const m of markers) expect(overlaps(labels[i], m)).toBe(false);
    }
    expect(r.minScale).toBeLessThan(1);
    expect(r.hidden).toBeGreaterThan(0);
  });

  it('shows more names when the panel is bigger or the font smaller', () => {
    const at = (W: number, font: number) => check(strip(24, W, W * 0.72), W, W * 0.72, font).r;
    const small = at(380, 8);
    expect(at(1140, 8).hidden).toBeLessThan(small.hidden);
    expect(at(380, 5).hidden).toBeLessThanOrEqual(small.hidden);
  });

  it('keeps names inside the panel edges', () => {
    const { r } = check([{ id: 'edge', x: 2, y: 20, w: 16, h: 16, text: 'Very long port name here' }], 380, 80);
    expect(r.ports.edge.label?.left).toBeGreaterThanOrEqual(0);
  });

  it('only shortens a name while most of it is left', () => {
    const ports: PanelPortBox[] = Array.from({ length: 30 }, (_, i) => ({ id: String(i), x: 10 + i * 12, y: 20, w: 10, h: 10, text: `Ch ${i + 10} Mic` }));
    const { r } = check(ports, 380, 60);
    for (const p of ports) {
      const l = r.ports[p.id].label;
      if (l && !l.full) expect([...l.text].length - 1).toBeGreaterThanOrEqual(Math.ceil([...p.text].length * 0.6));
    }
  });

  it('places connected ports first', () => {
    const ports: PanelPortBox[] = [
      { id: 'a', x: 100, y: 30, w: 16, h: 16, text: 'Left port name' },
      { id: 'b', x: 120, y: 30, w: 16, h: 16, text: 'Right port name', priority: 1 },
    ];
    const { r } = check(ports, 380, 48);
    expect(r.ports.b.label?.full).toBe(true);
  });

  it('fits a width where every name shows', () => {
    const ports = strip(24, 1, 1).map((p) => ({ x: p.x, y: p.y, w: p.w, h: p.h, text: p.text }));
    const w = fitPanelWidth(ports, { aspect: 0.72, fontPx: 8, measure, min: 380, max: 2400 });
    expect(w).toBeGreaterThan(380);
    expect(w % 10).toBe(0);
    const scaled = ports.map((p, i) => ({ id: String(i), ...p, x: p.x * w, y: p.y * w * 0.72 }));
    const r = layoutPanelPorts(scaled, { width: w, height: w * 0.72, fontPx: 8, measure });
    expect(r.hidden).toBe(0);
    expect(fitPanelWidth([{ x: 0.5, y: 0.5, w: 16, h: 16, text: 'One' }], { aspect: 0.5, fontPx: 8, measure, min: 380, max: 2400 })).toBe(380);
  });
});
