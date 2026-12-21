import type { Cable, CategoryId, Id, Project } from '../model/types';
import { FAMILY_INFO, getSignal } from '../catalog/signals';
import { getCategory } from '../catalog/categories';
import { cableRun, cableSignal, getPort } from './project';

export interface NumberContext {
  fam?: string;
  sig?: string;
  zone?: string;
  cat?: string;
}

const SEQ_RE = /\{(#+)\}/;

/** Replace tokens; returns [prefixWithoutSeq, formatter(seq)]. */
function compile(pattern: string, ctx: NumberContext): { prefix: string; format: (n: number) => string; regex: RegExp } {
  const sub = pattern
    .replace(/\{FAM\}/g, ctx.fam ?? 'X')
    .replace(/\{SIG\}/g, ctx.sig ?? 'SIG')
    .replace(/\{ZONE\}/g, ctx.zone ?? 'GEN')
    .replace(/\{CAT\}/g, ctx.cat ?? 'DEV');
  const m = SEQ_RE.exec(sub);
  const width = m ? m[1].length : 3;
  const [before, after] = m ? [sub.slice(0, m.index), sub.slice(m.index + m[0].length)] : [sub + '-', ''];
  const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return {
    prefix: before + '#' + after,
    format: (n) => before + String(n).padStart(width, '0') + after,
    regex: new RegExp('^' + esc(before) + '(\\d+)' + esc(after) + '$'),
  };
}

function nextFrom(existing: Iterable<string>, pattern: string, ctx: NumberContext, startAt: number): string {
  const c = compile(pattern, ctx);
  let max = startAt - 1;
  for (const e of existing) {
    const m = c.regex.exec(e);
    if (m) max = Math.max(max, parseInt(m[1], 10));
  }
  return c.format(max + 1);
}

export function cableContext(project: Project, cable: Pick<Cable, 'from' | 'to' | 'signal'> & Partial<Cable>): NumberContext {
  const sig = cableSignal(project, cable as Cable);
  const st = getSignal(sig);
  const fromDev = cable.from ? project.devices[cable.from.deviceId] : undefined;
  const zone = fromDev?.zoneId ? project.zones[fromDev.zoneId] : undefined;
  return { fam: FAMILY_INFO[st.family].letter, sig: st.short, zone: zone?.code ?? zone?.name.slice(0, 3).toUpperCase() };
}

export function nextCableNumber(project: Project, cable: Pick<Cable, 'from' | 'to' | 'signal'>, exclude?: Id): string {
  const ctx = cableContext(project, cable);
  const existing = Object.values(project.cables).filter((c) => c.id !== exclude).map((c) => c.number);
  return nextFrom(existing, project.settings.numbering.cablePattern, ctx, project.settings.numbering.startAt);
}

export function nextDeviceTag(project: Project, categoryId: CategoryId, zoneId?: Id, extraTaken: string[] = []): string {
  const zone = zoneId ? project.zones[zoneId] : undefined;
  const ctx: NumberContext = { cat: getCategory(categoryId).prefix, zone: zone?.code ?? zone?.name.slice(0, 3).toUpperCase(), fam: FAMILY_INFO[getCategory(categoryId).family].letter };
  const existing = [...Object.values(project.devices).map((d) => d.tag), ...extraTaken];
  return nextFrom(existing, project.settings.numbering.devicePattern, ctx, 1);
}

/**
 * Renumber every cable in a stable, readable order: by family, then source device tag,
 * then source port order. Returns cableId -> new number.
 */
export function planCableRenumber(project: Project): Record<Id, string> {
  const famOrder = Object.keys(FAMILY_INFO);
  const rows = Object.values(project.cables).map((c) => {
    const ctx = cableContext(project, c);
    const fromDev = c.from ? project.devices[c.from.deviceId] : undefined;
    const model = fromDev ? project.models[fromDev.modelId] : undefined;
    const portIdx = c.from && model ? model.ports.findIndex((p) => p.id === c.from!.portId) : 9999;
    const famIdx = famOrder.indexOf(getSignal(cableSignal(project, c)).family);
    return { c, ctx, key: [famIdx, fromDev?.tag ?? 'zzz', portIdx] as const };
  });
  rows.sort((a, b) => a.key[0] - b.key[0] || a.key[1].localeCompare(b.key[1], undefined, { numeric: true }) || a.key[2] - b.key[2]);
  const taken: string[] = [];
  const out: Record<Id, string> = {};
  for (const r of rows) {
    const n = nextFrom(taken, project.settings.numbering.cablePattern, r.ctx, project.settings.numbering.startAt);
    taken.push(n);
    out[r.c.id] = n;
  }
  return out;
}

/** A readable default cable label: "MIC-01 Out -> MIX-01 Ch 3". */
export function autoCableLabel(project: Project, cable: Cable): string {
  const side = (end: Cable['from']) => {
    if (!end) return '?';
    const d = project.devices[end.deviceId];
    const p = getPort(project, end.deviceId, end.portId);
    const user = d?.portLabels?.[end.portId];
    return `${d?.tag ?? '?'} ${user || p?.name || ''}`.trim();
  };
  if (project.cables[cable.id] && cable.loose) {
    const run = cableRun(project, cable.id);
    if (run.segments.length > 1) {
      const i = run.segments.findIndex((x) => x.cable.id === cable.id);
      return `${side(run.start)} > ${side(run.end)} (${i + 1}/${run.segments.length})`;
    }
  }
  return `${side(cable.from)} > ${side(cable.to)}`;
}
