import { FAMILY_INFO, signalFamily, type SignalFamily } from '@signalforge/core';

export const familyColor = (f: SignalFamily) => FAMILY_INFO[f]?.color ?? '#94a3b8';
export const signalColor = (signal: string | undefined) => familyColor(signalFamily(signal));

/** Common cable jacket colours (name -> hex) for the colour picker and "colour by jacket". */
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
];

export function jacketHex(color?: string, colorName?: string): string | undefined {
  if (color && /^#[0-9a-f]{3,8}$/i.test(color)) return color;
  const n = (colorName ?? color ?? '').toLowerCase();
  return JACKET_COLORS.find((c) => n.includes(c.name.toLowerCase()))?.hex;
}

export const SEVERITY_COLOR = { error: '#ef4444', warning: '#f59e0b', info: '#38bdf8' } as const;
