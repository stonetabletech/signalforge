/**
 * Lets dialogs and the inspector ask the schematic where things are on screen
 * (the schematic registers these while it is open).
 */
import { freePosition, type CableEndKey, type Id, type Project } from '@signalforge/core';

export type XY = { x: number; y: number };

export const schematicBridge: {
  /** Middle of the visible schematic, in drawing coordinates. */
  center?: () => XY;
  /** Where a cable's ends are drawn right now. */
  endPosition?: (cableId: Id, end: CableEndKey) => XY | undefined;
  /** Boxes taken by devices on the schematic (drawing coordinates). */
  occupied?: () => { x: number; y: number; w: number; h: number }[];
} = {};

/** Where to put new cables: the middle of the schematic view, else beside the existing devices. */
export function placementPoint(p: Project, span = 220): XY {
  const c = schematicBridge.center?.();
  const start = c ? { x: Math.round(c.x - span / 2), y: Math.round(c.y) } : (() => {
    const f = freePosition(p);
    return { x: f.x, y: f.y + 220 };
  })();
  // Step down until the new cable would not lie on top of another free end.
  const ends: XY[] = [];
  for (const cb of Object.values(p.cables)) for (const e of ['from', 'to'] as const) if (!cb[e] && cb.loose?.[e]) ends.push(cb.loose[e]!);
  const boxes = schematicBridge.occupied?.() ?? Object.values(p.devices).map((d) => ({ x: d.position.x, y: d.position.y, w: 260, h: 160 }));
  const clash = (y: number) =>
    ends.some((e) => Math.abs(e.y - y) < 36 && e.x > start.x - 60 && e.x < start.x + span + 60) ||
    boxes.some((b) => y > b.y - 30 && y < b.y + b.h + 30 && start.x + span + 70 > b.x && start.x - 70 < b.x + b.w);
  let y = start.y;
  for (let i = 0; i < 80 && clash(y); i++) y += 40;
  return { x: start.x, y };
}
