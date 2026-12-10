import { fitPanelWidth, getConnector, type DeviceInstance, type DeviceModel, type PanelFace, type ResolvedPort } from '@signalforge/core';

/** Default width of a panel drawing on the schematic, px. */
export const PANEL_W = 380;
export const PANEL_MIN_W = 240;
export const PANEL_MAX_W = 2400;

/** Port name size on panel drawings, px (the schematic toolbar slider). */
export const PORT_FONT = { min: 5, max: 14, def: 8 } as const;

/**
 * Height / width of the box a panel face is drawn in. The schematic's panel view and the
 * device editor both use it, so a face photo or diagram (shown with background-size: cover)
 * is cropped the same way in both and port positions line up with it.
 */
export function panelAspect(dims: DeviceModel['dimensions'] | undefined, face: PanelFace): number {
  const d = dims ?? {};
  const ratio = face === 'top' || face === 'bottom'
    ? (d.depthMm && d.widthMm ? d.depthMm / d.widthMm : 0.6)
    : (d.heightMm && d.widthMm ? d.heightMm / d.widthMm : 0.25);
  return Math.max(70 / 380, Math.min(320 / 380, ratio));
}

export function clampPanelWidth(w: number): number {
  return Math.min(PANEL_MAX_W, Math.max(PANEL_MIN_W, Math.round(w / 10) * 10));
}

/** Width a device's panel drawing is shown at, px. */
export function panelWidth(display: DeviceInstance['display']): number {
  const w = display?.panelWidth;
  return w && Number.isFinite(w) ? clampPanelWidth(w) : PANEL_W;
}

/** Marker shape and full size for a connector (matches the .pp-* styles). */
export function markerBox(connector: string): { shape: string; w: number; h: number } {
  const shape: string = getConnector(connector)?.shape ?? 'round';
  switch (shape) {
    case 'jack':
    case 'minijack':
    case 'rca':
      return { shape, w: 12, h: 12 };
    case 'rj45':
    case 'usb-a':
    case 'hdmi':
    case 'iec':
    case 'sans-large':
      return { shape, w: 16, h: 12 };
    case 'speakon':
    case 'xlr':
    case 'combo':
      return { shape, w: 18, h: 18 };
    default:
      return { shape, w: 16, h: 16 };
  }
}

let ctx: CanvasRenderingContext2D | null | undefined;
const widths = new Map<string, number>();
/** Width of a port name in px at font size `px`, in the app's font. */
export function measureText(text: string, px: number): number {
  const key = `${px}|${text}`;
  const known = widths.get(key);
  if (known !== undefined) return known;
  if (ctx === undefined) ctx = typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d');
  let w = [...text].length * px * 0.55;
  if (ctx) {
    ctx.font = `${px}px Inter, 'Segoe UI', system-ui, -apple-system, sans-serif`;
    w = ctx.measureText(text).width;
  }
  if (widths.size > 20000) widths.clear();
  widths.set(key, w);
  return w;
}

/** Narrowest panel width at which every port name on `face` shows in full. */
export function fitDevicePanel(ports: ResolvedPort[], device: DeviceInstance, model: DeviceModel | undefined, face: PanelFace, fontPx: number): number {
  const onFace = ports.filter((p) => (p.layout?.face ?? 'rear') === face);
  return fitPanelWidth(
    onFace.map((p) => {
      const b = markerBox(p.connector);
      return { x: p.layout?.x ?? 0.5, y: p.layout?.y ?? 0.5, w: b.w, h: b.h, text: device.portLabels?.[p.id] || p.name };
    }),
    { aspect: panelAspect(model?.dimensions, face), fontPx, measure: measureText, min: PANEL_W, max: PANEL_MAX_W },
  );
}
