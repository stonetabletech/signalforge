import { FAMILY_INFO, signalFamily, type SignalFamily } from '@signalforge/core';

/**
 * Line colour for each signal type. The defaults (power red, audio blue...) can be
 * changed per browser in Settings or from the schematic legend: someone who thinks
 * of power as green can have it green. A cable's own colour code never changes its line.
 */
const COLOR_KEY = 'sf:familyColors';
let overrides: Partial<Record<SignalFamily, string>> = (() => {
  try {
    const v = JSON.parse(localStorage.getItem(COLOR_KEY) ?? '{}');
    return v && typeof v === 'object' ? v : {};
  } catch {
    return {};
  }
})();

export const defaultFamilyColor = (f: SignalFamily) => FAMILY_INFO[f]?.color ?? '#94a3b8';
export const familyColor = (f: SignalFamily) => overrides[f] ?? defaultFamilyColor(f);
export const familyColorOverrides = () => ({ ...overrides });

/** Change (or with no colour, reset) the line colour of one signal type; all of them with no family. */
export function setFamilyColorOverride(f: SignalFamily | undefined, color?: string) {
  if (!f) overrides = {};
  else if (!color || color.toLowerCase() === defaultFamilyColor(f).toLowerCase()) delete overrides[f];
  else overrides = { ...overrides, [f]: color };
  localStorage.setItem(COLOR_KEY, JSON.stringify(overrides));
}
export const signalColor = (signal: string | undefined) => familyColor(signalFamily(signal));

/** Common cable colour codes (name -> hex) for the colour picker and "colour by colour code". */
export const JACKET_COLORS: { name: string; hex: string }[] = [
  { name: 'Black', hex: '#1f2937' },
  { name: 'Grey', hex: '#9ca3af' },
  { name: 'White', hex: '#f8fafc' },
  { name: 'Red', hex: '#ef4444' },
  { name: 'Orange', hex: '#f97316' },
  { name: 'Yellow', hex: '#eab308' },
  { name: 'Green', hex: '#22c55e' },
  { name: 'Blue', hex: '#3b82f6' },
  { name: 'Purple', hex: '#a855f7' },
  { name: 'Pink', hex: '#ec4899' },
  { name: 'Brown', hex: '#92400e' },
  { name: 'Cyan', hex: '#06b6d4' },
  { name: 'Lime', hex: '#84cc16' },
  { name: 'Navy', hex: '#1e3a8a' },
];

/** The nearest named colour for a custom colour (so "#d14b4b" reads as "Red" in lists). */
export function nearestColorName(hex: string): string | undefined {
  const rgb = (h: string) => {
    const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(h);
    return m ? [1, 2, 3].map((i) => parseInt(m[i], 16)) : undefined;
  };
  const a = rgb(hex);
  if (!a) return undefined;
  let best: { name: string; d: number } | undefined;
  for (const c of JACKET_COLORS) {
    const b = rgb(c.hex)!;
    const d = (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
    if (!best || d < best.d) best = { name: c.name, d };
  }
  return best?.name;
}

export function jacketHex(color?: string, colorName?: string): string | undefined {
  if (color && /^#[0-9a-f]{3,8}$/i.test(color)) return color;
  const n = (colorName ?? color ?? '').toLowerCase();
  return JACKET_COLORS.find((c) => n.includes(c.name.toLowerCase()))?.hex;
}

export const SEVERITY_COLOR = { error: '#ef4444', warning: '#f59e0b', info: '#38bdf8' } as const;
