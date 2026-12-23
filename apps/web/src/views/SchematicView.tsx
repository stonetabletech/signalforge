import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import {
  Background, BackgroundVariant, ConnectionMode, Controls, MiniMap, Panel, ReactFlow, ReactFlowProvider, applyNodeChanges, getNodesBounds, getViewportForBounds, useReactFlow,
  type Edge, type EdgeChange, type EdgeSelectionChange, type FinalConnectionState, type InternalNode, type Node, type NodeChange, type NodeSelectionChange,
} from '@xyflow/react';
import { toPng, toSvg } from 'html-to-image';
import { Download, LayoutGrid, Maximize, RotateCcw, SquareDashed, Type } from 'lucide-react';
import {
  FAMILY_INFO, SIGNAL_FAMILIES, attachEnd, cableFamily, detachEnd, endConnector, extendCable, getDevicePorts, isCableOnSchematic, issuesByCable, issuesByDevice, joinEnds, joinedEnd,
  moveLooseEnd, removeCable, removeDevice, shortConnectorName, signalFamily, sortedDevices, startCableFromPort, validateCable, validateProject,
  type Cable, type CableEndKey, type EndRef, type Id, type Issue, type PortRef, type SignalFamily,
} from '@signalforge/core';
import { useStore, type ColorBy } from '../store';
import { DeviceNode, ZoneNode, type DeviceNodeData, type DeviceNodeType, type ZoneNodeType } from '../components/DeviceNode';
import { CableEndNode, END_SIZE, JOINT_SIZE, type CableEndNodeData, type CableEndNodeType } from '../components/CableEndNode';
import { CableEdge, type CableEdgeType } from '../components/CableEdge';
import { defaultFamilyColor, familyColor, familyColorOverrides, jacketHex } from '../lib/colors';
import { autoLayout } from '../lib/layout';
import { downloadDataUrl, safeName } from '../lib/download';
import { PORT_FONT } from '../lib/panel';
import { schematicBridge, type XY } from '../lib/schematicBridge';

const noop = () => {};
const nodeTypes = { device: DeviceNode, zone: ZoneNode, end: CableEndNode };
const edgeTypes = { cable: CableEdge };

/** How close (screen pixels) a dragged plug must be to a port or another plug to plug into it. */
const SNAP_PX = 26;
/** Shorter drags than this (screen pixels) out of a port are treated as a click, not a new cable. */
const MIN_DRAG_PX = 18;

export function SchematicView() {
  return (
    <ReactFlowProvider>
      <Canvas />
    </ReactFlowProvider>
  );
}

type AnyNode = DeviceNodeType | CableEndNodeType;

const refKey = (r: EndRef) => `${r.cableId}:${r.end}`;
function parseRef(s: string): EndRef {
  const i = s.lastIndexOf(':');
  return { cableId: s.slice(0, i), end: s.slice(i + 1) as CableEndKey };
}
const endNodeId = (r: EndRef) => `end:${refKey(r)}`;
const jointNodeId = (a: EndRef, b: EndRef) => `joint:${[refKey(a), refKey(b)].sort().join('|')}`;
/** The cable ends drawn by an end / joint node, from its id. */
function refsOfNode(id: string): EndRef[] {
  if (id.startsWith('end:')) return [parseRef(id.slice(4))];
  if (id.startsWith('joint:')) return id.slice(6).split('|').map(parseRef);
  return [];
}

function sameDeviceData(a: DeviceNodeData, b: DeviceNodeData) {
  return a.deviceId === b.deviceId && a.family === b.family && a.severity === b.severity && a.zoneColor === b.zoneColor && a.dim === b.dim && JSON.stringify(a.connected) === JSON.stringify(b.connected) && JSON.stringify(a.portIssues) === JSON.stringify(b.portIssues);
}
const sameEndData = (a: CableEndNodeData, b: CableEndNodeData) => JSON.stringify(a) === JSON.stringify(b);

type SnapTarget = { kind: 'port'; port: PortRef; at: XY } | { kind: 'end'; ref: EndRef; nodeId: string; at: XY };

function Canvas() {
  const project = useStore((s) => s.project)!;
  const family = useStore((s) => s.family);
  const colorBy = useStore((s) => s.colorBy);
  const showZones = useStore((s) => s.showZones);
  const portLabelPx = useStore((s) => s.portLabelPx);
  const selection = useStore((s) => s.selection);
  const focus = useStore((s) => s.focus);
  const colorVersion = useStore((s) => s.colorVersion);
  const { update, connect, select, setFamily, setColorBy, toggleZones, setPortLabelPx, setFamilyColor, toast } = useStore.getState();
  const rf = useReactFlow();
  const wrapper = useRef<HTMLDivElement>(null);
  const [layingOut, setLayingOut] = useState(false);
  const [snapNode, setSnapNode] = useState<string | undefined>();
  const snapRef = useRef<SnapTarget | undefined>(undefined);

  const issues = useMemo(() => validateProject(project), [project]);
  const cableSev = useMemo(() => issuesByCable(issues), [issues]);
  const devSev = useMemo(() => issuesByDevice(issues), [issues]);
  const portIssues = useMemo(() => {
    const m = new Map<Id, Record<string, 'error' | 'warning'>>();
    for (const i of issues as Issue[]) {
      if (i.severity === 'info') continue;
      for (const p of i.ports ?? []) {
        const r = m.get(p.deviceId) ?? {};
        if (r[p.portId] !== 'error') r[p.portId] = i.severity;
        m.set(p.deviceId, r);
      }
    }
    return m;
  }, [issues]);
  /** Problems where two plugs meet (keyed "cableId:end", both sides). */
  const joinIssues = useMemo(() => {
    const m = new Map<string, 'error' | 'warning'>();
    for (const i of issues) {
      if (!i.id.startsWith('join:') || i.severity === 'info') continue;
      const ref = parseRef(i.id.slice(5));
      const c = project.cables[ref.cableId];
      const other = c && joinedEnd(project, c, ref.end);
      for (const k of [refKey(ref), other ? refKey({ cableId: other.cable.id, end: other.end }) : '']) if (k && m.get(k) !== 'error') m.set(k, i.severity);
    }
    return m;
  }, [issues, project]);

  const visibleCables = useMemo(
    () => Object.values(project.cables).filter((c) => isCableOnSchematic(project, c) && (family === 'all' || cableFamily(project, c) === family)),
    [project, family],
  );
  const visibleIds = useMemo(() => new Set(visibleCables.map((c) => c.id)), [visibleCables]);

  const lineColor = useCallback(
    (c: Cable) => {
      if (colorBy === 'jacket') return jacketHex(c.color, c.colorName) ?? '#64748b';
      if (colorBy === 'zone') {
        const dev = c.from ?? c.to;
        return project.zones[project.devices[dev?.deviceId ?? '']?.zoneId ?? '']?.color ?? '#64748b';
      }
      return familyColor(cableFamily(project, c));
    },
    // colorVersion: signal colours can be changed by the user
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [colorBy, project, colorVersion],
  );

  // ---------------------------------------------------------------- free ends (one node per loose plug, or per pair of plugs pushed together)
  type EndInfo = { id: string; joint: boolean; refs: EndRef[]; center: XY; handleFor: Map<string, string>; cableSide: 'left' | 'right' };
  const endInfos = useMemo(() => {
    const out = new Map<string, EndInfo>();
    const byRef = new Map<string, EndInfo>();
    const otherX = (c: Cable, end: CableEndKey) => {
      const o = end === 'from' ? 'to' : 'from';
      const dev = c[o] ? project.devices[c[o]!.deviceId] : undefined;
      if (dev) return dev.position.x + 120;
      return c.loose?.[o]?.x ?? 0;
    };
    for (const c of visibleCables) {
      for (const end of ['from', 'to'] as const) {
        if (c[end]) continue;
        const le = c.loose?.[end];
        if (!le) continue;
        const ref = { cableId: c.id, end };
        if (byRef.has(refKey(ref))) continue;
        const j = joinedEnd(project, c, end);
        if (j && visibleIds.has(j.cable.id)) {
          const other = { cableId: j.cable.id, end: j.end };
          // Left plug = the cable that comes in from further left.
          const pair = otherX(c, end) <= otherX(j.cable, j.end) ? [ref, other] : [other, ref];
          const info: EndInfo = { id: jointNodeId(ref, other), joint: true, refs: pair, center: { x: le.x, y: le.y }, handleFor: new Map([[refKey(pair[0]), 'c0'], [refKey(pair[1]), 'c1']]), cableSide: 'left' };
          out.set(info.id, info);
          byRef.set(refKey(ref), info);
          byRef.set(refKey(other), info);
        } else {
          const info: EndInfo = { id: endNodeId(ref), joint: false, refs: [ref], center: { x: le.x, y: le.y }, handleFor: new Map([[refKey(ref), 'c']]), cableSide: otherX(c, end) <= le.x ? 'left' : 'right' };
          out.set(info.id, info);
          byRef.set(refKey(ref), info);
        }
      }
    }
    return { nodes: out, byRef };
  }, [visibleCables, visibleIds, project]);

  // ---------------------------------------------------------------- nodes (local state for smooth dragging)
  const [nodes, setNodes] = useState<AnyNode[]>([]);
  useEffect(() => {
    const connected = new Map<Id, Record<string, number>>();
    for (const c of visibleCables) {
      for (const e of [c.from, c.to]) {
        if (!e) continue;
        const r = connected.get(e.deviceId) ?? {};
        r[e.portId] = (r[e.portId] ?? 0) + 1;
        connected.set(e.deviceId, r);
      }
    }
    setNodes((prev) => {
      const old = new Map(prev.map((n) => [n.id, n]));
      const devs: AnyNode[] = sortedDevices(project).map((d) => {
        const o = old.get(d.id) as DeviceNodeType | undefined;
        const dim = family !== 'all' && !getDevicePorts(project, d).some((p) => signalFamily(p.signal) === family);
        const data: DeviceNodeData = {
          deviceId: d.id,
          connected: connected.get(d.id) ?? {},
          portIssues: portIssues.get(d.id) ?? {},
          severity: devSev.get(d.id),
          family,
          zoneColor: d.zoneId ? project.zones[d.zoneId]?.color : undefined,
          dim,
        };
        return {
          ...(o ?? {}),
          id: d.id,
          type: 'device' as const,
          position: o?.dragging ? o.position : d.position,
          data: o && sameDeviceData(o.data, data) ? o.data : data,
        };
      });
      const ends: AnyNode[] = [...endInfos.nodes.values()].map((info) => {
        const o = old.get(info.id) as CableEndNodeType | undefined;
        const cables = info.refs.map((r) => project.cables[r.cableId]);
        const connectors = info.refs.map((r, i) => endConnector(cables[i], r.end));
        const names = connectors.map((cn) => (cn ? shortConnectorName(cn) : 'connector not set'));
        const problem = info.refs.map((r) => joinIssues.get(refKey(r))).reduce<'error' | 'warning' | undefined>((a, b) => (a === 'error' || b === 'error' ? 'error' : a ?? b), undefined);
        const size = info.joint ? JOINT_SIZE : END_SIZE;
        const endName = (r: EndRef) => `${project.cables[r.cableId]?.number ?? '?'} end ${r.end === 'from' ? 'A' : 'B'}`;
        const title = info.joint
          ? `${endName(info.refs[0])} (${names[0]}) plugged into ${endName(info.refs[1])} (${names[1]}).\nDrag to move. Click to see or change the connectors.`
          : `${endName(info.refs[0])}: ${names[0]} - not plugged in.\nDrag the plug onto a port or another free end to plug it in; drag from the dot to plug another cable into it.`;
        const data: CableEndNodeData = {
          joint: info.joint,
          ends: info.refs.map(refKey),
          connectors,
          color: lineColor(cables[0]),
          cableSide: info.cableSide,
          label: info.joint ? '' : connectors[0] ? shortConnectorName(connectors[0]) : '?',
          title,
          problem,
          snap: snapNode === info.id || undefined,
          adapter: !info.joint && cables[0].kind === 'adapter' ? true : undefined,
        };
        return {
          ...(o ?? {}),
          id: info.id,
          type: 'end' as const,
          position: o?.dragging ? o.position : { x: info.center.x - size.w / 2, y: info.center.y - size.h / 2 },
          data: o && sameEndData(o.data, data) ? o.data : data,
          deletable: false,
          zIndex: 5,
        };
      });
      return [...devs, ...ends];
    });
  }, [project, family, visibleCables, portIssues, devSev, endInfos, joinIssues, lineColor, snapNode]);

  const zoneNodes = useMemo<ZoneNodeType[]>(() => {
    if (!showZones) return [];
    const out: ZoneNodeType[] = [];
    for (const z of Object.values(project.zones)) {
      const members = nodes.filter((n) => n.type === 'device' && project.devices[n.id]?.zoneId === z.id);
      if (!members.length) continue;
      let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
      for (const n of members) {
        const w = n.measured?.width ?? 240;
        const h = n.measured?.height ?? 160;
        x1 = Math.min(x1, n.position.x);
        y1 = Math.min(y1, n.position.y);
        x2 = Math.max(x2, n.position.x + w);
        y2 = Math.max(y2, n.position.y + h);
      }
      const pad = 28;
      const width = x2 - x1 + pad * 2;
      const height = y2 - y1 + pad * 2 + 18;
      out.push({ id: `zone:${z.id}`, type: 'zone', position: { x: x1 - pad, y: y1 - pad - 18 }, width, height, style: { width, height }, data: { name: z.name, color: z.color, count: members.length }, selectable: false, draggable: true, dragHandle: '.zone-label', focusable: false, zIndex: -1 });
    }
    return out;
  }, [nodes, project.zones, project.devices, showZones]);

  // Selected state comes from the store at render time (never a render late).
  const allNodes = useMemo<Node[]>(() => {
    const devs = new Set(selection.devices);
    const ends = new Set((selection.ends ?? []).map(refKey));
    const withSel = nodes.map((n) => {
      const sel = n.type === 'device' ? devs.has(n.id) : refsOfNode(n.id).some((r) => ends.has(refKey(r)));
      return n.selected === sel ? n : { ...n, selected: sel };
    });
    return [...zoneNodes, ...withSel];
  }, [zoneNodes, nodes, selection.devices, selection.ends]);

  // ---------------------------------------------------------------- edges (derived from the project)
  const edges = useMemo<CableEdgeType[]>(() => {
    const pairCount = new Map<string, number>();
    const side = (c: Cable, end: CableEndKey): { node: string; handle: string } | undefined => {
      const e = c[end];
      if (e) return { node: e.deviceId, handle: e.portId };
      const ref = { cableId: c.id, end };
      const info = endInfos.byRef.get(refKey(ref));
      return info ? { node: info.id, handle: info.handleFor.get(refKey(ref))! } : undefined;
    };
    const out: CableEdgeType[] = [];
    for (const c of visibleCables) {
      const s = side(c, 'from'), t = side(c, 'to');
      if (!s || !t) continue;
      const pair = [s.node, t.node].sort().join('|');
      const n = pairCount.get(pair) ?? 0;
      pairCount.set(pair, n + 1);
      const selected = selection.cables.includes(c.id);
      const a = endConnector(c, 'from'), b = endConnector(c, 'to');
      const adapter = c.kind === 'adapter';
      const len = c.lengthM ? ` · ${c.lengthM}m` : '';
      out.push({
        id: c.id,
        type: 'cable' as const,
        source: s.node,
        sourceHandle: s.handle,
        target: t.node,
        targetHandle: t.handle,
        selected,
        zIndex: 1,
        reconnectable: selected ? (c.from && c.to ? true : c.from ? 'source' : c.to ? 'target' : false) : false,
        data: {
          cableId: c.id,
          color: lineColor(c),
          label: adapter ? `${c.number} · ${a ? shortConnectorName(a) : '?'} → ${b ? shortConnectorName(b) : '?'}` : `${c.number}${len}`,
          kind: c.kind,
          severity: cableSev.get(c.id),
          status: c.status,
          offset: (n % 5) * 8,
          ends: { from: a ? shortConnectorName(a) : '?', to: b ? shortConnectorName(b) : '?' },
          onDevice: { from: !!c.from, to: !!c.to },
          colorCode: jacketHex(c.color, c.colorName),
        },
      });
    }
    return out;
  }, [visibleCables, endInfos, selection.cables, cableSev, lineColor]);

  // ---------------------------------------------------------------- geometry helpers
  const handleCenter = useCallback(
    (node: InternalNode, handleId: string): XY | undefined => {
      const hb = node.internals.handleBounds;
      const h = [...(hb?.source ?? []), ...(hb?.target ?? [])].find((x) => x.id === handleId);
      if (!h) return undefined;
      return { x: node.internals.positionAbsolute.x + h.x + h.width / 2, y: node.internals.positionAbsolute.y + h.y + h.height / 2 };
    },
    [],
  );

  /** Something a plug dragged to `at` would plug into: the nearest port, or another single free end. */
  const findSnap = useCallback(
    (at: XY, dragged: Set<string>, ownRefs: Set<string>): SnapTarget | undefined => {
      const r = SNAP_PX / rf.getViewport().zoom;
      let best: SnapTarget | undefined;
      let bestD = r;
      for (const n of rf.getNodes()) {
        if (dragged.has(n.id)) continue;
        const inode = rf.getInternalNode(n.id);
        if (!inode) continue;
        if (n.type === 'device') {
          const { x, y } = inode.internals.positionAbsolute;
          const w = n.measured?.width ?? 300, h = n.measured?.height ?? 200;
          if (at.x < x - r || at.x > x + w + r || at.y < y - r || at.y > y + h + r) continue;
          for (const hd of [...(inode.internals.handleBounds?.source ?? []), ...(inode.internals.handleBounds?.target ?? [])]) {
            if (!hd.id) continue;
            const c = { x: x + hd.x + hd.width / 2, y: y + hd.y + hd.height / 2 };
            const d = Math.hypot(c.x - at.x, c.y - at.y);
            if (d < bestD) {
              bestD = d;
              best = { kind: 'port', port: { deviceId: n.id, portId: hd.id }, at: c };
            }
          }
        } else if (n.type === 'end') {
          const data = n.data as CableEndNodeData;
          if (data.joint || ownRefs.has(data.ends[0])) continue;
          const c = { x: inode.internals.positionAbsolute.x + END_SIZE.w / 2, y: inode.internals.positionAbsolute.y + END_SIZE.h / 2 };
          const d = Math.hypot(c.x - at.x, c.y - at.y);
          if (d < bestD) {
            bestD = d;
            best = { kind: 'end', ref: parseRef(data.ends[0]), nodeId: n.id, at: c };
          }
        }
      }
      return best;
    },
    [rf],
  );

  /** Tell the user straight away if what they just plugged in does not fit. */
  const reportCable = useCallback(
    (id: Id | undefined) => {
      const p = useStore.getState().project;
      const c = id ? p?.cables[id] : undefined;
      if (!p || !c) return;
      const bad = validateCable(p, c).filter((i) => i.severity !== 'info' && i.rule !== 'missing-length');
      const worst = bad.find((i) => i.severity === 'error') ?? bad.find((i) => i.id.startsWith('join:'));
      if (worst) toast(`${c.number}: ${worst.message}${worst.fix ? ' - ' + worst.fix : ''}`, worst.severity === 'error' ? 'error' : 'warn');
    },
    [toast],
  );

  const tryUpdate = useCallback(
    (fn: Parameters<typeof update>[0]) => {
      try {
        update(fn);
        return true;
      } catch (e) {
        toast((e as Error).message, 'error');
        return false;
      }
    },
    [update, toast],
  );

  // ---------------------------------------------------------------- bridge for dialogs / inspector
  useEffect(() => {
    schematicBridge.center = () => {
      const el = wrapper.current;
      if (!el) return { x: 0, y: 0 };
      const r = el.getBoundingClientRect();
      return rf.screenToFlowPosition({ x: r.left + r.width / 2, y: r.top + r.height / 2 });
    };
    schematicBridge.endPosition = (cableId, end) => {
      const c = useStore.getState().project?.cables[cableId];
      if (!c) return undefined;
      const le = c.loose?.[end];
      if (!c[end] && le) return { x: le.x, y: le.y };
      const e = c[end];
      const inode = e ? rf.getInternalNode(e.deviceId) : undefined;
      return inode && e ? handleCenter(inode, e.portId) : undefined;
    };
    schematicBridge.occupied = () =>
      rf.getNodes().filter((n) => n.type === 'device').map((n) => ({ x: n.position.x, y: n.position.y, w: n.measured?.width ?? 260, h: n.measured?.height ?? 160 }));
    return () => {
      schematicBridge.occupied = undefined;
      schematicBridge.center = undefined;
      schematicBridge.endPosition = undefined;
    };
  }, [rf, handleCenter]);

  // ---------------------------------------------------------------- handlers
  /**
   * Selection lives in the store; React Flow's own select changes (clicks, shift-clicks, box select)
   * are passed straight to it so nodes, cables and the inspector never disagree.
   */
  const applyNodeSelect = useCallback((changes: NodeSelectionChange[]) => {
    const cur = useStore.getState().selection;
    const devices = new Set(cur.devices);
    const ends = new Map((cur.ends ?? []).map((r) => [refKey(r), r]));
    const cables = new Set(cur.cables);
    for (const c of changes) {
      if (c.id.startsWith('end:') || c.id.startsWith('joint:')) {
        const refs = refsOfNode(c.id);
        for (const r of refs) {
          if (c.selected) {
            ends.set(refKey(r), r);
            cables.add(r.cableId);
          } else if (ends.delete(refKey(r))) cables.delete(r.cableId);
        }
      } else if (c.selected) devices.add(c.id);
      else devices.delete(c.id);
    }
    useStore.getState().select({ devices: [...devices], cables: [...cables], ends: [...ends.values()] });
  }, []);

  const onEdgesChange = useCallback((changes: EdgeChange[]) => {
    const sel = changes.filter((c): c is EdgeSelectionChange => c.type === 'select');
    if (!sel.length) return;
    const cur = useStore.getState().selection;
    const cables = new Set(cur.cables);
    const endCables = new Set((cur.ends ?? []).map((r) => r.cableId));
    for (const c of sel) {
      if (c.selected) cables.add(c.id);
      else if (!endCables.has(c.id)) cables.delete(c.id);
    }
    // Clicking a cable line forgets an end picked earlier on another cable.
    const ends = (cur.ends ?? []).filter((r) => cables.has(r.cableId));
    useStore.getState().select({ devices: cur.devices, cables: [...cables], ends });
  }, []);

  const onNodesChange = useCallback(
    (changes: NodeChange[]) => {
      const mine = changes.filter((c) => !('id' in c) || !String(c.id).startsWith('zone:'));
      setNodes((nds) => applyNodeChanges(mine.filter((c) => c.type !== 'select'), nds as Node[]) as AnyNode[]);
      const sel = mine.filter((c): c is NodeSelectionChange => c.type === 'select');
      if (sel.length) applyNodeSelect(sel);
    },
    [applyNodeSelect],
  );

  const centerOf = (n: Node): XY => {
    const s = (n.data as CableEndNodeData).joint ? JOINT_SIZE : END_SIZE;
    return { x: n.position.x + s.w / 2, y: n.position.y + s.h / 2 };
  };

  /** Dragging a zone by its name tag moves everything in it: its devices and any free plugs lying inside its frame. */
  const zoneDrag = useRef<{ start: XY; members: Map<string, XY> } | undefined>(undefined);
  const onNodeDragStart = useCallback((_: unknown, node: Node) => {
    if (node.type !== 'zone') return;
    const zoneId = node.id.slice(5);
    const w = node.width ?? 0, h = node.height ?? 0;
    const p = useStore.getState().project;
    const members = new Map<string, XY>();
    for (const n of rf.getNodes()) {
      if (n.type === 'device' && p?.devices[n.id]?.zoneId === zoneId) members.set(n.id, { ...n.position });
      else if (n.type === 'end') {
        const c = centerOf(n);
        if (c.x > node.position.x && c.x < node.position.x + w && c.y > node.position.y && c.y < node.position.y + h) members.set(n.id, { ...n.position });
      }
    }
    zoneDrag.current = { start: { ...node.position }, members };
  }, [rf]);

  const onNodeDrag = useCallback(
    (_: unknown, node: Node, dragged: Node[]) => {
      const zd = zoneDrag.current;
      if (node.type === 'zone') {
        if (!zd) return;
        const dx = node.position.x - zd.start.x, dy = node.position.y - zd.start.y;
        setNodes((nds) => nds.map((n) => {
          const s0 = zd.members.get(n.id);
          return s0 ? { ...n, position: { x: s0.x + dx, y: s0.y + dy } } : n;
        }));
        return;
      }
      // Only a single free plug dragged on its own can be plugged in by dropping it.
      if (node.type !== 'end' || (node.data as CableEndNodeData).joint || dragged.length > 1) {
        if (snapRef.current) {
          snapRef.current = undefined;
          setSnapNode(undefined);
        }
        return;
      }
      const ref = (node.data as CableEndNodeData).ends[0];
      const s = findSnap(centerOf(node), new Set([node.id]), new Set([ref]));
      snapRef.current = s;
      setSnapNode((cur) => (s ? (cur === node.id ? cur : node.id) : undefined));
    },
    [findSnap],
  );

  const onNodeDragStop = useCallback(
    (_: unknown, node: Node, dragged: Node[]) => {
      if (node.type === 'zone') {
        const zd = zoneDrag.current;
        zoneDrag.current = undefined;
        if (!zd) return;
        const dx = Math.round(node.position.x - zd.start.x), dy = Math.round(node.position.y - zd.start.y);
        if (!dx && !dy) return;
        update((p) => {
          for (const [id, s0] of zd.members) {
            if (p.devices[id]) p.devices[id].position = { x: Math.round(s0.x + dx), y: Math.round(s0.y + dy) };
            else if (id.startsWith('end:') || id.startsWith('joint:')) {
              const ref = refsOfNode(id)[0];
              const size = id.startsWith('joint:') ? JOINT_SIZE : END_SIZE;
              moveLooseEnd(p, ref.cableId, ref.end, { x: s0.x + dx + size.w / 2, y: s0.y + dy + size.h / 2 });
            }
          }
        });
        return;
      }
      const snap = snapRef.current;
      snapRef.current = undefined;
      setSnapNode(undefined);
      let report: Id | undefined;
      tryUpdate((p) => {
        for (const n of dragged) {
          if (n.type === 'device' && p.devices[n.id]) {
            p.devices[n.id].position = { x: Math.round(n.position.x), y: Math.round(n.position.y) };
          } else if (n.type === 'end') {
            const data = n.data as CableEndNodeData;
            const ref = parseRef(data.ends[0]);
            if (snap && n.id === node.id && !data.joint) {
              if (snap.kind === 'port') attachEnd(p, ref.cableId, ref.end, snap.port);
              else joinEnds(p, ref, snap.ref, snap.at);
              report = ref.cableId;
            } else {
              moveLooseEnd(p, ref.cableId, ref.end, centerOf(n));
            }
          }
        }
      });
      reportCable(report);
    },
    [tryUpdate, reportCable],
  );

  /** Drag out of a port or a plug's tip dot: draws a cable to wherever it is let go. */
  /** React Flow also calls onConnectEnd when a cable's end is dragged (reconnect); that is handled in onReconnectEnd. */
  const reconnecting = useRef(false);
  const onConnectEnd = useCallback(
    (event: MouseEvent | TouchEvent, st: FinalConnectionState) => {
      if (reconnecting.current) return;
      if (!st.fromNode || !st.fromHandle) return;
      const pt = 'changedTouches' in event ? event.changedTouches[0] : event;
      const drop = rf.screenToFlowPosition({ x: pt.clientX, y: pt.clientY });
      const zoom = rf.getViewport().zoom;
      const fromXY = st.from ?? drop;
      const toNode = st.toNode && st.toHandle?.id ? st.toNode : undefined;
      if (!toNode && Math.hypot(drop.x - fromXY.x, drop.y - fromXY.y) * zoom < MIN_DRAG_PX) return;
      const fromId = st.fromNode.id, fromHandle = st.fromHandle.id ?? '';
      const fromIsEnd = st.fromNode.type === 'end';
      const fromRef = fromIsEnd ? parseRef((st.fromNode.data as CableEndNodeData).ends[0]) : undefined;
      const toIsEnd = toNode?.type === 'end';
      const toRef = toIsEnd ? parseRef((toNode!.data as CableEndNodeData).ends[0]) : undefined;
      const toPort: PortRef | undefined = toNode?.type === 'device' ? { deviceId: toNode.id, portId: st.toHandle!.id! } : undefined;
      if (toNode && toNode.id === fromId && st.toHandle?.id === fromHandle) return;

      let made: Id | undefined;
      if (!fromIsEnd && toPort) {
        // Port to port: the usual cable between two devices.
        made = connect({ deviceId: fromId, portId: fromHandle }, toPort);
        if (made) select({ cables: [made] });
        return;
      }
      const ok = tryUpdate((p) => {
        if (!fromIsEnd) {
          const port = { deviceId: fromId, portId: fromHandle };
          if (toRef) made = extendCable(p, toRef, port).id;
          else made = startCableFromPort(p, port, drop).id;
        } else if (fromRef) {
          if (toPort) made = extendCable(p, fromRef, toPort).id;
          else if (toRef) {
            const c = extendCable(p, fromRef, toNode ? centerOf(toNode as unknown as Node) : drop);
            joinEnds(p, { cableId: c.id, end: fromRef.end }, toRef);
            made = c.id;
          } else made = extendCable(p, fromRef, drop).id;
        }
      });
      if (ok && made) {
        select({ cables: [made] });
        reportCable(made);
      }
    },
    [rf, connect, select, tryUpdate, reportCable],
  );

  /** Drag the end of a selected cable off a port: onto another port, onto a free plug, or into empty space. */
  const onReconnectEnd = useCallback(
    (event: MouseEvent | TouchEvent, edge: Edge, handleType: 'source' | 'target', st: FinalConnectionState) => {
      reconnecting.current = false;
      // handleType is the end that stayed put.
      const end: CableEndKey = handleType === 'target' ? 'from' : 'to';
      const pt = 'changedTouches' in event ? event.changedTouches[0] : event;
      const drop = rf.screenToFlowPosition({ x: pt.clientX, y: pt.clientY });
      const c = useStore.getState().project?.cables[edge.id];
      if (!c?.[end]) return;
      const toNode = st.toNode && st.toHandle?.id ? st.toNode : undefined;
      if (toNode?.type === 'device') {
        if (c[end]!.deviceId === toNode.id && c[end]!.portId === st.toHandle!.id) return;
        tryUpdate((p) => attachEnd(p, c.id, end, { deviceId: toNode.id, portId: st.toHandle!.id! }));
      } else if (toNode?.type === 'end') {
        const other = parseRef((toNode.data as CableEndNodeData).ends[0]);
        if (other.cableId === c.id) return;
        tryUpdate((p) => joinEnds(p, { cableId: c.id, end }, other, centerOf(toNode as unknown as Node)));
      } else {
        const from = st.from;
        if (from && Math.hypot(drop.x - from.x, drop.y - from.y) * rf.getViewport().zoom < MIN_DRAG_PX) return;
        tryUpdate((p) => detachEnd(p, c.id, end, drop));
      }
      reportCable(c.id);
    },
    [rf, tryUpdate, reportCable],
  );

  const onDelete = useCallback(
    ({ nodes: ns, edges: es }: { nodes: Node[]; edges: Edge[] }) => {
      const devs = ns.filter((n) => n.type === 'device').map((n) => n.id);
      if (!devs.length && !es.length) return;
      update((p) => {
        for (const e of es) removeCable(p, e.id);
        for (const d of devs) removeDevice(p, d);
      });
      select({});
    },
    [update, select],
  );

  const onDrop = useCallback(
    (e: DragEvent) => {
      e.preventDefault();
      const modelId = e.dataTransfer.getData('application/x-signalforge-model');
      if (!modelId) return;
      const pos = rf.screenToFlowPosition({ x: e.clientX, y: e.clientY });
      const s = useStore.getState();
      const model = s.project?.models[modelId] ?? s.library.user.find((m) => m.id === modelId) ?? s.library.builtin.find((m) => m.id === modelId);
      if (!model) return;
      const ids = s.addModel(model, { position: { x: Math.round(pos.x), y: Math.round(pos.y) } });
      select({ devices: ids });
    },
    [rf, select],
  );

  useEffect(() => {
    if (!focus?.deviceIds.length) return;
    const t = setTimeout(() => rf.fitView({ nodes: focus.deviceIds.map((id) => ({ id })), padding: 0.5, duration: 450, maxZoom: 1.2 }), 60);
    return () => clearTimeout(t);
  }, [focus, rf]);

  async function runLayout() {
    setLayingOut(true);
    try {
      const sizes: Record<Id, { w: number; h: number }> = {};
      for (const n of rf.getNodes()) if (n.type === 'device') sizes[n.id] = { w: n.measured?.width ?? 240, h: n.measured?.height ?? 160 };
      const sel = useStore.getState().selection.devices;
      const pos = await autoLayout(project, sizes, { byZone: showZones, includePower: family === 'power', onlyIds: sel.length > 1 ? new Set(sel) : undefined });
      if (sel.length > 1) {
        // Keep a partial layout near where the selection was.
        const minX = Math.min(...sel.map((id) => project.devices[id].position.x));
        const minY = Math.min(...sel.map((id) => project.devices[id].position.y));
        for (const id of Object.keys(pos)) pos[id] = { x: pos[id].x - 80 + minX, y: pos[id].y - 80 + minY };
      }
      update((p) => {
        for (const [id, xy] of Object.entries(pos)) if (p.devices[id]) p.devices[id].position = xy;
      });
      setTimeout(() => rf.fitView({ padding: 0.12, duration: 400, maxZoom: 1 }), 80);
    } catch (e) {
      toast(`Auto-layout failed: ${(e as Error).message}`, 'error');
    } finally {
      setLayingOut(false);
    }
  }

  async function exportImage(kind: 'png' | 'svg') {
    const ns = rf.getNodes();
    if (!ns.length) return;
    const b = getNodesBounds(ns);
    const W = Math.min(9000, Math.round(b.width + 160));
    const H = Math.min(9000, Math.round(b.height + 160));
    const vp = getViewportForBounds(b, W, H, 0.1, 2, 0.04);
    const el = wrapper.current?.querySelector('.react-flow__viewport') as HTMLElement | null;
    if (!el) return;
    const fn = kind === 'png' ? toPng : toSvg;
    const url = await fn(el, { backgroundColor: '#0b1220', width: W, height: H, pixelRatio: kind === 'png' ? 2 : 1, style: { width: `${W}px`, height: `${H}px`, transform: `translate(${vp.x}px, ${vp.y}px) scale(${vp.zoom})` } });
    downloadDataUrl(url, `${safeName(project.name)}-schematic${family === 'all' ? '' : '-' + family}.${kind}`);
  }

  const empty = !Object.keys(project.devices).length && !visibleCables.length;
  const overrides = familyColorOverrides();
  void colorVersion;

  return (
    <div className="canvas-wrap" ref={wrapper} onDragOver={(e) => e.preventDefault()} onDrop={onDrop}>
      <ReactFlow
        nodes={allNodes}
        edges={edges as Edge[]}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        onNodesChange={onNodesChange}
        onNodeDrag={onNodeDrag}
        onNodeDragStart={onNodeDragStart}
        onNodeDragStop={onNodeDragStop}
        onConnectEnd={onConnectEnd}
        // React Flow only shows the drag handles on a cable's ends when onReconnect is set; onReconnectEnd does the work.
        onReconnect={noop}
        onReconnectStart={() => (reconnecting.current = true)}
        onReconnectEnd={onReconnectEnd}
        onEdgesChange={onEdgesChange}
        onDelete={onDelete}
        onPaneClick={() => select({})}
        isValidConnection={(c) => !(c.source === c.target && c.sourceHandle === c.targetHandle)}
        connectionMode={ConnectionMode.Loose}
        connectionRadius={28}
        connectOnClick={false}
        reconnectRadius={14}
        deleteKeyCode={['Delete', 'Backspace']}
        multiSelectionKeyCode={['Shift', 'Meta', 'Control']}
        minZoom={0.05}
        maxZoom={3}
        fitView
        fitViewOptions={{ maxZoom: 1, padding: 0.15 }}
        snapToGrid
        snapGrid={[10, 10]}
        proOptions={{ hideAttribution: true }}
        colorMode="dark"
        defaultEdgeOptions={{ type: 'cable' }}
        onlyRenderVisibleElements={Object.keys(project.devices).length > 150}
      >
        <Background variant={BackgroundVariant.Dots} gap={20} size={1} color="#1e293b" />
        <Controls position="bottom-right" />
        <MiniMap
          position="bottom-left"
          pannable
          zoomable
          nodeColor={(n) => (n.type === 'zone' ? 'transparent' : n.type === 'end' ? (n.data as CableEndNodeData).color : (n.data as DeviceNodeData).zoneColor ?? '#475569')}
          maskColor="rgba(2,6,23,.7)"
          style={{ background: '#0f172a' }}
        />
        <Panel position="top-left" className="canvas-toolbar">
          <div className="seg">
            <button className={family === 'all' ? 'on' : ''} onClick={() => setFamily('all')}>
              All
            </button>
            {SIGNAL_FAMILIES.map((f) => (
              <button key={f} className={family === f ? 'on' : ''} onClick={() => setFamily(f as SignalFamily)} style={{ borderBottomColor: familyColor(f as SignalFamily) }} title={`Show only ${FAMILY_INFO[f as SignalFamily].name} (layer filter)`}>
                {FAMILY_INFO[f as SignalFamily].name}
              </button>
            ))}
          </div>
          <select value={colorBy} onChange={(e) => setColorBy(e.target.value as ColorBy)} title="Line colours">
            <option value="signal">Lines: signal colour</option>
            <option value="jacket">Lines: cable colour code</option>
            <option value="zone">Lines: zone colour</option>
          </select>
          <button className={showZones ? 'on' : ''} onClick={toggleZones} title="Show zone/location frames">
            <SquareDashed size={15} /> Zones
          </button>
          <label className="tb-range" title="Size of port names on panel drawings. Names that would overlap are hidden; hover a port to read it.">
            <Type size={14} />
            <input type="range" min={PORT_FONT.min} max={PORT_FONT.max} step={0.5} value={portLabelPx} onChange={(e) => setPortLabelPx(Number(e.target.value))} aria-label="Port name size" />
            <output>{portLabelPx}px</output>
          </label>
          <button onClick={runLayout} disabled={layingOut} title="Auto-arrange (signal flows left to right; select several devices to arrange just those)">
            <LayoutGrid size={15} /> {layingOut ? 'Arranging…' : 'Auto-layout'}
          </button>
          <button onClick={() => rf.fitView({ padding: 0.12, duration: 300, maxZoom: 1 })} title="Fit to screen">
            <Maximize size={15} />
          </button>
          <button onClick={() => void exportImage('png')} title="Export PNG">
            <Download size={15} /> PNG
          </button>
          <button onClick={() => void exportImage('svg')} title="Export SVG">
            SVG
          </button>
        </Panel>
        <Panel position="top-right" className="legend">
          {colorBy === 'signal' && (
            <div className="legend-colors" title="Click a colour to change it (saved in this browser)">
              {SIGNAL_FAMILIES.map((f) => (
                <label key={f} className="legend-color">
                  <input type="color" value={familyColor(f as SignalFamily)} onChange={(e) => setFamilyColor(f as SignalFamily, e.target.value)} aria-label={`${FAMILY_INFO[f as SignalFamily].name} line colour`} />
                  <span className="ln solid" style={{ borderColor: familyColor(f as SignalFamily) }} />
                  {FAMILY_INFO[f as SignalFamily].name}
                  {overrides[f as SignalFamily] && overrides[f as SignalFamily] !== defaultFamilyColor(f as SignalFamily) && <span className="muted"> *</span>}
                </label>
              ))}
              {Object.keys(overrides).length > 0 && (
                <button className="small link" onClick={() => setFamilyColor(undefined)} title="Put every signal colour back to the default">
                  <RotateCcw size={11} /> default colours
                </button>
              )}
            </div>
          )}
          <div>
            <span className="ln solid" /> cable
          </div>
          <div>
            <span className="ln thick" /> adapter
          </div>
          <div>
            <span className="ln dotted" /> plugged direct
          </div>
          <div>
            <span className="ln dashed" /> wireless
          </div>
          <div>
            <span className="ln halo" /> problem
          </div>
        </Panel>
        {empty && (
          <Panel position="top-center" className="empty-hint">
            <h3>Start documenting your system</h3>
            <p>
              Click <b>Add item → Add device</b> (top bar) and type what is printed on the equipment - e.g. <i>ALLEN &amp; HEATH ZED2402 MIXER S/NO. Z242X-01001330</i>. Known items are added instantly; anything else is researched by AI in the background (ports, power, dimensions, regional SKU).
            </p>
            <p>Or drag a generic item from the library on the left, paste a whole equipment list with <b>Import list</b>, or ask the assistant.</p>
            <p>
              Then drag from a port dot to another port to draw a cable - or let go in empty space for a cable with a free end. Drag from a free end's dot to plug another cable into it. <b>Add item → Add cable / Add adapter</b> builds one with any connectors.
            </p>
          </Panel>
        )}
      </ReactFlow>
    </div>
  );
}
