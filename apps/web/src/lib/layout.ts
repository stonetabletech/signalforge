import ELK from 'elkjs/lib/elk.bundled.js';
import { cableFamily, getCategory, type DeviceInstance, type Id, type Project } from '@signalforge/core';

const elk = new ELK();

/**
 * Column hint by what a device does, so even an unwired drawing reads left to right:
 * sources, then DI/receivers, then mixers/processing, then amps/computers, then speakers/displays, then power.
 */
const STAGE: Record<string, number> = {
  mic: 0, instrument: 0, camera: 0,
  di: 1, splitter: 1, converter: 1,
  mixer: 2, hub: 2, adapter: 2,
  amp: 3, computer: 3,
  speaker: 4, display: 4,
  outlet: 5, 'power-strip': 5, ups: 5, 'power-source': 5,
};
const STAGE_BY_CATEGORY: Record<string, number> = {
  'wireless-tx': 0, 'drum-kit': 0, 'media-player': 0, webcam: 0,
  'wireless-mic': 1, stagebox: 1, 'instrument-amp': 1,
  'video-switcher': 2, matrix: 2, dsp: 2, equalizer: 2, dynamics: 2, effects: 2, 'feedback-suppressor': 2, 'lighting-console': 2,
  recorder: 3, encoder: 3, 'headphone-amp': 3, 'network-switch': 3, router: 3, 'access-point': 3, 'dmx-node': 3,
  headphones: 4, iem: 4, 'monitor-wedge': 4, screen: 4, 'lighting-fixture': 4,
};
function stageOf(project: Project, d: DeviceInstance): number {
  const cat = project.models[d.modelId]?.category;
  const c = getCategory(cat);
  return STAGE_BY_CATEGORY[c.id] ?? (c.role ? STAGE[c.role] : undefined) ?? 2;
}

interface ElkNode {
  id: string;
  width?: number;
  height?: number;
  x?: number;
  y?: number;
  children?: ElkNode[];
  layoutOptions?: Record<string, string>;
  edges?: { id: string; sources: string[]; targets: string[] }[];
}

/**
 * Signal-flow layout: sources on the left, destinations on the right, one
 * group per zone. Power cables are ignored unless the power layer is shown
 * (otherwise every multiplug would be dragged to the far left).
 */
export async function autoLayout(project: Project, sizes: Record<Id, { w: number; h: number }>, opts: { byZone: boolean; includePower: boolean; onlyIds?: Set<Id> }): Promise<Record<Id, { x: number; y: number }>> {
  const devices = Object.values(project.devices).filter((d) => !opts.onlyIds || opts.onlyIds.has(d.id));
  const ids = new Set(devices.map((d) => d.id));
  const node = (id: Id, partition = true): ElkNode => ({
    id,
    width: sizes[id]?.w ?? 240,
    height: sizes[id]?.h ?? 160,
    ...(partition ? { layoutOptions: { 'elk.partitioning.partition': String(stageOf(project, project.devices[id])) } } : {}),
  });
  const edges = Object.values(project.cables)
    .filter((c) => c.from && c.to && ids.has(c.from.deviceId) && ids.has(c.to.deviceId) && c.from.deviceId !== c.to.deviceId)
    .filter((c) => opts.includePower || cableFamily(project, c) !== 'power')
    .map((c) => ({ id: c.id, sources: [c.from!.deviceId], targets: [c.to!.deviceId] }));
  const groupOpts = { 'elk.padding': '[top=46,left=24,bottom=24,right=24]', 'elk.partitioning.activate': 'true' };
  let children: ElkNode[];
  if (opts.byZone) {
    const byZone = new Map<string, ElkNode[]>();
    const loose: ElkNode[] = [];
    for (const d of devices) {
      if (d.zoneId && project.zones[d.zoneId]) byZone.set(d.zoneId, [...(byZone.get(d.zoneId) ?? []), node(d.id)]);
      else loose.push(node(d.id));
    }
    children = [...[...byZone.entries()].map(([z, ns]) => ({ id: `zone:${z}`, children: ns, layoutOptions: groupOpts })), ...loose];
  } else children = devices.map((d) => node(d.id));

  const graph: ElkNode = {
    id: 'root',
    layoutOptions: {
      'elk.algorithm': 'layered',
      'elk.direction': 'RIGHT',
      'elk.hierarchyHandling': 'INCLUDE_CHILDREN',
      'elk.spacing.nodeNode': '48',
      'elk.layered.spacing.nodeNodeBetweenLayers': '120',
      'elk.spacing.componentComponent': '80',
      'elk.edgeRouting': 'ORTHOGONAL',
      'elk.layered.nodePlacement.strategy': 'BRANDES_KOEPF',
      'elk.layered.crossingMinimization.strategy': 'LAYER_SWEEP',
      'elk.partitioning.activate': 'true',
    },
    children,
    edges,
  };
  let out: ElkNode;
  try {
    out = (await elk.layout(graph as never)) as unknown as ElkNode;
  } catch {
    // Column hints can conflict with unusual wiring (e.g. feedback loops); fall back to pure signal flow.
    const strip = (n: ElkNode): ElkNode => ({ ...n, layoutOptions: Object.fromEntries(Object.entries(n.layoutOptions ?? {}).filter(([k]) => !k.startsWith('elk.partitioning'))), children: n.children?.map(strip) });
    out = (await elk.layout(strip(graph) as never)) as unknown as ElkNode;
  }
  const pos: Record<Id, { x: number; y: number }> = {};
  const walk = (n: ElkNode, ox: number, oy: number) => {
    for (const c of n.children ?? []) {
      const x = ox + (c.x ?? 0);
      const y = oy + (c.y ?? 0);
      if (c.id.startsWith('zone:')) walk(c, x, y);
      else pos[c.id] = { x: Math.round(x), y: Math.round(y) };
    }
  };
  walk(out, 80, 80);
  return pos;
}
