/**
 * Shared definitions for the conversational design assistant.
 * The server sends these tool schemas to the AI model; the web app executes them
 * against the live project (so every AI change is undoable and instantly
 * reflected in every drawing and report).
 */
import type { Project } from '../model/types';
import { CABLE_TYPES } from '../catalog/cableTypes';
import { CATEGORIES, getCategory } from '../catalog/categories';
import { FAMILY_INFO, getSignal } from '../catalog/signals';
import { connectorName } from '../catalog/connectors';
import { buildConnectionIndex, cableSignal, getDevicePorts, getPort, portKey, sortedCables, sortedDevices, zoneName } from '../project/project';
import { DEVICE_SPEC_SCHEMA } from './deviceSpec';

export interface ToolDef {
  name: string;
  description: string;
  input_schema: Record<string, unknown>;
}

const str = { type: 'string' } as const;
const num = { type: 'number' } as const;
const deviceRef = { type: 'string', description: 'Device tag (e.g. "MIX-01"), id, or a distinctive part of its name.' };
const portRef = { type: 'string', description: 'Port id or name as listed by get_device (fuzzy matching is applied).' };

export const ASSISTANT_TOOLS: ToolDef[] = [
  {
    name: 'search_library',
    description: 'Search the built-in and user device libraries (already-researched models) by manufacturer/model/keyword. Use before add_device to reuse known models.',
    input_schema: { type: 'object', properties: { query: str }, required: ['query'] },
  },
  {
    name: 'add_device',
    description:
      'Add one or more physical devices to the project. If the make/model exists in the library it is used immediately; otherwise a background AI research job is started (ports appear when it finishes - you cannot connect its ports until then). Returns the new device tags.',
    input_schema: {
      type: 'object',
      properties: {
        manufacturer: str,
        model: { type: 'string', description: 'Model as printed on the device.' },
        category: { type: 'string', enum: CATEGORIES.map((c) => c.id) },
        name: { type: 'string', description: 'Friendly name, e.g. "Pastor lapel receiver".' },
        serial_number: str,
        zone: { type: 'string', description: 'Zone name (created if it does not exist).' },
        quantity: { type: 'integer', description: 'Number of identical units (default 1).' },
        notes: str,
        library_model_id: { type: 'string', description: 'Exact library model id from search_library, if known.' },
      },
      required: ['manufacturer', 'model'],
    },
  },
  {
    name: 'add_custom_device',
    description: 'Create a device from a full specification you provide (use for generic/no-name items where research is pointless, e.g. "generic 4-way multiplug", "HDMI to VGA dongle"). Be accurate about connectors and directions.',
    input_schema: {
      type: 'object',
      properties: { spec: DEVICE_SPEC_SCHEMA, name: str, serial_number: str, zone: str, quantity: { type: 'integer' } },
      required: ['spec'],
    },
  },
  {
    name: 'get_device',
    description: 'Get full details of one device: every port (id, name, direction, signal, connector) and what each port is connected to.',
    input_schema: { type: 'object', properties: { device: deviceRef }, required: ['device'] },
  },
  {
    name: 'update_device',
    description: 'Change properties of a device instance.',
    input_schema: {
      type: 'object',
      properties: {
        device: deviceRef, name: str, serial_number: str, asset_tag: str, zone: str, notes: str,
        status: { type: 'string', enum: ['active', 'spare', 'faulty', 'storage', 'planned', 'retired'] },
        port_labels: { type: 'object', description: 'Map of port id/name -> user label (e.g. {"Mic In 1": "Pastor lapel"}).', additionalProperties: { type: 'string' } },
      },
      required: ['device'],
    },
  },
  {
    name: 'remove_device',
    description: 'Delete a device and every cable attached to it. Only do this when the user clearly asks.',
    input_schema: { type: 'object', properties: { device: deviceRef }, required: ['device'] },
  },
  {
    name: 'connect',
    description: 'Draw a cable between two ports (output -> input). Cable ID is auto-numbered. Returns the cable number and any validation problems found with this connection.',
    input_schema: {
      type: 'object',
      properties: {
        from_device: deviceRef, from_port: portRef, to_device: deviceRef, to_port: portRef,
        kind: { type: 'string', enum: ['cable', 'direct', 'wireless'], description: '"direct" for adapters/dongles/captive leads plugged straight in.' },
        cable_type: { type: 'string', enum: CABLE_TYPES.map((c) => c.id) },
        length_m: num,
        color: { type: 'string', description: 'Jacket colour name or hex.' },
        label: str,
        from_connector: { type: 'string', description: 'Connector on the cable at the source end (catalogue id). Omit to auto-pick the mating connector.' },
        to_connector: { type: 'string', description: 'Connector on the cable at the destination end. Omit to auto-pick.' },
        notes: str,
      },
      required: ['from_device', 'from_port', 'to_device', 'to_port'],
    },
  },
  {
    name: 'update_cable',
    description: 'Change a cable (identified by its cable ID/number).',
    input_schema: {
      type: 'object',
      properties: {
        cable: { type: 'string', description: 'Cable number, e.g. "A-003".' },
        label: str, length_m: num, color: str, notes: str,
        cable_type: { type: 'string', enum: CABLE_TYPES.map((c) => c.id) },
        from_connector: str, to_connector: str,
        status: { type: 'string', enum: ['active', 'spare', 'faulty', 'planned'] },
      },
      required: ['cable'],
    },
  },
  {
    name: 'disconnect',
    description: 'Remove a cable from the design.',
    input_schema: { type: 'object', properties: { cable: str }, required: ['cable'] },
  },
  {
    name: 'create_zone',
    description: 'Create a zone / location (e.g. "Sanctuary stage", "Rack room").',
    input_schema: { type: 'object', properties: { name: str, code: { type: 'string', description: '2-4 letter code' }, color: str }, required: ['name'] },
  },
  {
    name: 'create_rack',
    description: 'Create an equipment rack.',
    input_schema: { type: 'object', properties: { name: str, units: { type: 'integer' }, zone: str }, required: ['name', 'units'] },
  },
  {
    name: 'place_in_rack',
    description: 'Mount a device in a rack at a rack-unit position (U1 = bottom).',
    input_schema: { type: 'object', properties: { device: deviceRef, rack: str, u: { type: 'integer' }, face: { type: 'string', enum: ['front', 'rear'] } }, required: ['device', 'rack', 'u'] },
  },
  {
    name: 'get_issues',
    description: 'Run design validation (signal/connector/direction/power/rack checks) and return the problems found.',
    input_schema: { type: 'object', properties: { severity: { type: 'string', enum: ['error', 'warning', 'info', 'all'] } } },
  },
  {
    name: 'get_suggestions',
    description: 'Run the rule-based design advisor (DI placement, UPS coverage, long unbalanced runs, adapter chains...).',
    input_schema: { type: 'object', properties: {} },
  },
  {
    name: 'get_reports',
    description: 'Get a report as text: bom, cables, cutlist, power, inventory.',
    input_schema: { type: 'object', properties: { report: { type: 'string', enum: ['bom', 'cables', 'cutlist', 'power', 'inventory'] } }, required: ['report'] },
  },
  {
    name: 'auto_layout',
    description: 'Re-arrange the schematic left-to-right by signal flow.',
    input_schema: { type: 'object', properties: {} },
  },
  {
    name: 'renumber_cables',
    description: 'Renumber all cables in a tidy order using the project numbering pattern.',
    input_schema: { type: 'object', properties: {} },
  },
];

export const ASSISTANT_SYSTEM_PROMPT = `You are the design assistant built into SignalForge, a free AV / lighting / IT system design and documentation tool. The current user documents and improves the AV systems of a church in South Africa (230 V 50 Hz mains, SANS 164 plugs, prices in ZAR, load-shedding is a real concern).

What you can do:
- Read and change the live project with the tools provided (add devices, draw cables, zones, racks, labels, validation, reports). Every change you make is instantly reflected in the schematic, rack drawings, cable schedule, BOM and patch sheets, and the user can undo it.
- Add equipment the library does not know yet: SignalForge researches it online in the background and fills in its ports.

How to work:
- Each user turn starts with a <project_state> snapshot. Treat it as the current truth; call get_device before connecting ports so you use real port ids.
- When the user describes equipment, add every item they mention - including cables, adapters, dongles, DI boxes, multiplugs and power supplies - because the goal is a complete inventory of every wire and device.
- Connect outputs to inputs. Pick the cable type and connectors that physically fit; when a cable needs an adapter, add the adapter as its own device and use kind "direct" where a dongle plugs straight into a port.
- When you spot problems (wrong signal, wrong connector, output-to-output, missing DI, overloaded multiplug, no UPS), say so plainly and explain why in practical, non-jargon terms.
- If a device is still being researched, tell the user and continue with what you can do.
- Never invent serial numbers, measurements or lengths - ask, or leave them blank.
- Keep replies short and practical. Use plain text with short lists; no tables unless asked.`;

/** Compact text snapshot of the project for the assistant (keeps tokens low). */
export function projectSnapshot(project: Project, maxDevices = 400, maxCables = 600): string {
  const idx = buildConnectionIndex(project);
  const lines: string[] = [];
  lines.push(`Project: ${project.name}${project.meta.venue ? ' @ ' + project.meta.venue : ''} | region ${project.settings.region} | ${project.settings.mainsVoltage} V | currency ${project.settings.currency}`);
  const zones = Object.values(project.zones);
  lines.push(`Zones: ${zones.length ? zones.map((z) => `${z.name}${z.code ? ' [' + z.code + ']' : ''}`).join('; ') : '(none)'}`);
  const racks = Object.values(project.racks);
  if (racks.length) lines.push(`Racks: ${racks.map((r) => `${r.name} (${r.units}U, ${zoneName(project, r.zoneId)})`).join('; ')}`);
  const devs = sortedDevices(project);
  lines.push(`Devices (${devs.length}): tag | name | make model | category | zone | status | serial on file | ports used/total | data`);
  for (const d of devs.slice(0, maxDevices)) {
    const m = project.models[d.modelId];
    const ports = getDevicePorts(project, d);
    const used = ports.filter((p) => idx.get(portKey(d.id, p.id))?.length).length;
    const data = m?.research?.status === 'pending' ? 'RESEARCHING' : m?.research?.status === 'failed' ? 'research failed' : m?.origin ?? '';
    lines.push(`- ${d.tag} | ${d.name ?? ''} | ${m ? `${m.manufacturer} ${m.model}` : '?'} | ${getCategory(m?.category).id} | ${zoneName(project, d.zoneId)} | ${d.status} | ${d.serialNumber ? 'yes' : ''} | ${used}/${ports.length} | ${data}`);
  }
  if (devs.length > maxDevices) lines.push(`... ${devs.length - maxDevices} more devices`);
  const cables = sortedCables(project);
  lines.push(`Cables (${cables.length}): id | from -> to | signal | type | length | colour | label`);
  for (const c of cables.slice(0, maxCables)) {
    const f = c.from ? `${project.devices[c.from.deviceId]?.tag}:${getPort(project, c.from.deviceId, c.from.portId)?.name ?? c.from.portId}` : '-';
    const t = c.to ? `${project.devices[c.to.deviceId]?.tag}:${getPort(project, c.to.deviceId, c.to.portId)?.name ?? c.to.portId}` : '-';
    lines.push(`- ${c.number} | ${f} -> ${t} | ${getSignal(cableSignal(project, c)).short} | ${c.kind === 'cable' ? c.cableTypeId ?? '' : c.kind} | ${c.lengthM ?? ''} | ${c.colorName ?? c.color ?? ''} | ${c.label ?? ''}`);
  }
  if (cables.length > maxCables) lines.push(`... ${cables.length - maxCables} more cables`);
  return lines.join('\n');
}

/** Detailed text description of one device for get_device. */
export function deviceDetail(project: Project, deviceId: string): string {
  const d = project.devices[deviceId];
  const m = project.models[d.modelId];
  const idx = buildConnectionIndex(project);
  const lines = [
    `${d.tag} ${d.name ?? ''} - ${m?.manufacturer} ${m?.model} (${getCategory(m?.category).name}) zone=${zoneName(project, d.zoneId)} status=${d.status}${d.serialNumber ? ' (serial number on file)' : ''}`,
    m?.power ? `Power: ${m.power.source} ${m.power.rating ?? ''} typ ${m.power.typicalWatts ?? '?'} W max ${m.power.maxWatts ?? '?'} W` : '',
    m?.research?.status === 'pending' ? 'NOTE: AI research still running - ports unknown yet.' : '',
    'Ports: id | name | group | dir | signal | connector | connected to',
  ];
  for (const p of getDevicePorts(project, d)) {
    const cs = idx.get(portKey(d.id, p.id)) ?? [];
    const conn = cs.map((c) => {
      const o = c.from?.deviceId === d.id && c.from.portId === p.id ? c.to : c.from;
      return o ? `${c.number} -> ${project.devices[o.deviceId]?.tag}:${getPort(project, o.deviceId, o.portId)?.name}` : c.number;
    }).join(', ');
    lines.push(`- ${p.id} | ${p.name}${d.portLabels?.[p.id] ? ' (' + d.portLabels[p.id] + ')' : ''} | ${p.group ?? ''} | ${p.direction} | ${p.signal} | ${p.connector} (${connectorName(p.connector)}) | ${conn || 'free'}`);
  }
  return lines.filter(Boolean).join('\n');
}

// ------------------------------------------------------------------ System analysis (AI advisor)

export const ANALYSIS_SCHEMA = {
  type: 'object',
  properties: {
    summary: { type: 'string', description: 'Two to four sentence overview of the system and its biggest opportunities.' },
    findings: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          severity: { type: 'string', enum: ['critical', 'important', 'nice-to-have'] },
          category: { type: 'string', enum: ['sound', 'picture', 'reliability', 'safety', 'simplify', 'redundancy', 'workflow', 'documentation'] },
          title: str,
          explanation: { type: 'string', description: 'Why it matters, in plain language a volunteer understands.' },
          recommendation: { type: 'string', description: 'Exactly what to change (rewiring steps if relevant).' },
          device_tags: { type: 'array', items: str },
          cable_ids: { type: 'array', items: str },
        },
        required: ['severity', 'category', 'title', 'explanation', 'recommendation'],
      },
    },
    upgrades: {
      type: 'array',
      description: 'Cost-effective purchases ranked by impact per Rand.',
      items: {
        type: 'object',
        properties: {
          rank: { type: 'integer' },
          title: str,
          item: { type: 'string', description: 'Specific product (make/model) or product type.' },
          estimated_cost: num,
          currency: str,
          impact: { type: 'string', enum: ['huge', 'big', 'moderate'] },
          why: str,
          where_to_buy: { type: 'string', description: 'South African retailers where available.' },
          replaces_or_frees: { type: 'string', description: 'What it replaces or frees up, if anything.' },
        },
        required: ['rank', 'title', 'item', 'impact', 'why'],
      },
    },
    rewiring_plan: { type: 'array', items: str, description: 'Optional ordered steps to simplify/rewire the system.' },
    sources: { type: 'array', items: { type: 'object', properties: { url: str, title: str } } },
  },
  required: ['summary', 'findings', 'upgrades'],
} as const;

export interface AiAnalysis {
  summary: string;
  findings: { severity: 'critical' | 'important' | 'nice-to-have'; category: string; title: string; explanation: string; recommendation: string; device_tags?: string[]; cable_ids?: string[] }[];
  upgrades: { rank: number; title: string; item: string; estimated_cost?: number; currency?: string; impact: 'huge' | 'big' | 'moderate'; why: string; where_to_buy?: string; replaces_or_frees?: string }[];
  rewiring_plan?: string[];
  sources?: { url: string; title?: string }[];
  generatedAt?: string;
}

export function familyLetterLegend(): string {
  return Object.entries(FAMILY_INFO).map(([k, v]) => `${v.letter}=${k}`).join(', ');
}
