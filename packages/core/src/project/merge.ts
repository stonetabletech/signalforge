/**
 * Combining two people's edits to the same project (cloud sync).
 *
 * `base` is the version both sides started from, `local` has this computer's
 * changes and `remote` has everyone else's. Changes on different things (two
 * devices, a cable and a zone, two fields of one device) are all kept. Where
 * both sides changed the very same value differently, this computer's change
 * wins. Afterwards `repairProject` removes references that the combination
 * left pointing at nothing (e.g. a cable added to a device someone else deleted).
 */
import type { Project } from '../model/types';
import { nowIso } from './project';

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);

export function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== typeof b || !a || !b || typeof a !== 'object') return false;
  if (Array.isArray(a)) {
    if (!Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (!deepEqual(a[i], b[i])) return false;
    return true;
  }
  if (Array.isArray(b)) return false;
  const ao = a as Record<string, unknown>;
  const bo = b as Record<string, unknown>;
  const ak = Object.keys(ao).filter((k) => ao[k] !== undefined);
  const bk = Object.keys(bo).filter((k) => bo[k] !== undefined);
  if (ak.length !== bk.length) return false;
  for (const k of ak) if (!deepEqual(ao[k], bo[k])) return false;
  return true;
}

/**
 * Three-way merge of JSON values (`undefined` = absent). Objects are merged key
 * by key; arrays and plain values are taken whole from the side that changed
 * them, or from `local` when both did.
 */
export function merge3(base: unknown, local: unknown, remote: unknown): unknown {
  if (local === remote || deepEqual(local, remote)) return local;
  if (deepEqual(base, local)) return remote;
  if (deepEqual(base, remote)) return local;
  if (isObj(local) && isObj(remote)) {
    const b = isObj(base) ? base : {};
    const out: Record<string, unknown> = {};
    for (const k of new Set([...Object.keys(local), ...Object.keys(remote)])) {
      const v = merge3(b[k], local[k], remote[k]);
      if (v !== undefined) out[k] = v;
    }
    return out;
  }
  return local;
}

/**
 * Fix references left dangling by a merge. `sources` are other versions of the
 * project to take a missing device model from.
 */
export function repairProject(p: Project, sources: (Project | undefined)[] = []): Project {
  for (const d of Object.values(p.devices)) {
    for (const id of [d.modelId, ...(d.modules ?? []).map((m) => m.modelId)]) {
      if (p.models[id]) continue;
      const m = sources.find((s) => s?.models?.[id])?.models[id];
      if (m) p.models[id] = structuredClone(m);
    }
    if (d.zoneId && !p.zones[d.zoneId]) delete d.zoneId;
    if (d.rack && !p.racks[d.rack.rackId]) delete d.rack;
    if (d.accessoryOf && !p.devices[d.accessoryOf]) delete d.accessoryOf;
  }
  for (const c of Object.values(p.cables)) {
    // Same rule as deleting a device: its cables go with it.
    if ((c.from && !p.devices[c.from.deviceId]) || (c.to && !p.devices[c.to.deviceId])) {
      delete p.cables[c.id];
      continue;
    }
    if (c.bundleId && !p.bundles[c.bundleId]) delete c.bundleId;
  }
  // Cable-to-cable joins must point at an end that exists and points back.
  for (const c of Object.values(p.cables)) {
    for (const e of ['from', 'to'] as const) {
      const le = c.loose?.[e];
      if (!le) continue;
      if (c[e]) {
        delete c.loose![e];
        continue;
      }
      const j = le.joined;
      const back = j ? p.cables[j.cableId]?.loose?.[j.end]?.joined : undefined;
      if (j && (!back || back.cableId !== c.id || back.end !== e)) delete le.joined;
    }
    if (c.loose && !c.loose.from && !c.loose.to) delete c.loose;
  }
  return p;
}

/** Combine this computer's version of a project with the cloud's. */
export function mergeProjects(base: Project | undefined, local: Project, remote: Project): Project {
  if (deepEqual(local, remote)) return local;
  const merged = merge3(base, local, remote) as Project;
  merged.id = local.id;
  const changedHere = !deepEqual(base, local);
  const changedThere = !deepEqual(base, remote);
  // A real combination of both sides is a new version.
  if (changedHere && changedThere) merged.meta = { ...merged.meta, updatedAt: nowIso() };
  return repairProject(merged, [remote, local, base]);
}
