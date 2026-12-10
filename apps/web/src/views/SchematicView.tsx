import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import {
  Background, BackgroundVariant, ConnectionMode, Controls, MiniMap, Panel, ReactFlow, ReactFlowProvider, applyNodeChanges, getNodesBounds, getViewportForBounds, useReactFlow,
  type Connection, type Edge, type Node, type NodeChange, type OnSelectionChangeParams,
} from '@xyflow/react';
import { toPng, toSvg } from 'html-to-image';
import { Download, LayoutGrid, Maximize, SquareDashed, Type } from 'lucide-react';
import {
  FAMILY_INFO, SIGNAL_FAMILIES, cableFamily, getDevicePorts, issuesByCable, issuesByDevice, removeCable, removeDevice, signalFamily, sortedDevices, validateProject,
  type Id, type Issue, type SignalFamily,
} from '@signalforge/core';
import { useStore, type ColorBy } from '../store';
import { DeviceNode, ZoneNode, type DeviceNodeData, type DeviceNodeType, type ZoneNodeType } from '../components/DeviceNode';
import { CableEdge, type CableEdgeType } from '../components/CableEdge';
import { familyColor, jacketHex } from '../lib/colors';
import { autoLayout } from '../lib/layout';
import { downloadDataUrl, safeName } from '../lib/download';
import { PORT_FONT } from '../lib/panel';

const nodeTypes = { device: DeviceNode, zone: ZoneNode };
const edgeTypes = { cable: CableEdge };

export function SchematicView() {
  return (
    <ReactFlowProvider>
      <Canvas />
    </ReactFlowProvider>
  );
}

function sameData(a: DeviceNodeData, b: DeviceNodeData) {
  return a.deviceId === b.deviceId && a.family === b.family && a.severity === b.severity && a.zoneColor === b.zoneColor && a.dim === b.dim && JSON.stringify(a.connected) === JSON.stringify(b.connected) && JSON.stringify(a.portIssues) === JSON.stringify(b.portIssues);
}

function Canvas() {
  const project = useStore((s) => s.project)!;
  const family = useStore((s) => s.family);
  const colorBy = useStore((s) => s.colorBy);
  const showZones = useStore((s) => s.showZones);
  const portLabelPx = useStore((s) => s.portLabelPx);
  const selection = useStore((s) => s.selection);
  const focus = useStore((s) => s.focus);
  const { update, connect, select, setFamily, setColorBy, toggleZones, setPortLabelPx, toast } = useStore.getState();
  const rf = useReactFlow();
  const wrapper = useRef<HTMLDivElement>(null);
  const [layingOut, setLayingOut] = useState(false);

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

  const visibleCables = useMemo(
    () => Object.values(project.cables).filter((c) => c.from && c.to && project.devices[c.from.deviceId] && project.devices[c.to.deviceId] && (family === 'all' || cableFamily(project, c) === family)),
    [project, family],
  );

  // ---------------------------------------------------------------- nodes (local state for smooth dragging)
  const [nodes, setNodes] = useState<DeviceNodeType[]>([]);
  useEffect(() => {
    const connected = new Map<Id, Record<string, number>>();
    for (const c of visibleCables) {
      for (const e of [c.from!, c.to!]) {
        const r = connected.get(e.deviceId) ?? {};
        r[e.portId] = (r[e.portId] ?? 0) + 1;
        connected.set(e.deviceId, r);
      }
    }
    setNodes((prev) => {
      const old = new Map(prev.map((n) => [n.id, n]));
      return sortedDevices(project).map((d) => {
        const o = old.get(d.id);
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
          data: o && sameData(o.data, data) ? o.data : data,
          selected: selection.devices.includes(d.id),
        };
      });
    });
  }, [project, family, selection.devices, visibleCables, portIssues, devSev]);

  const zoneNodes = useMemo<ZoneNodeType[]>(() => {
    if (!showZones) return [];
    const out: ZoneNodeType[] = [];
    for (const z of Object.values(project.zones)) {
      const members = nodes.filter((n) => project.devices[n.id]?.zoneId === z.id);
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
      out.push({ id: `zone:${z.id}`, type: 'zone', position: { x: x1 - pad, y: y1 - pad - 18 }, width, height, style: { width, height }, data: { name: z.name, color: z.color, count: members.length }, selectable: false, draggable: false, focusable: false, zIndex: -1 });
    }
    return out;
  }, [nodes, project.zones, project.devices, showZones]);

  const allNodes = useMemo<Node[]>(() => [...zoneNodes, ...nodes], [zoneNodes, nodes]);

  // ---------------------------------------------------------------- edges (derived from the project)
  const edges = useMemo<CableEdgeType[]>(() => {
    const pairCount = new Map<string, number>();
    return visibleCables.map((c) => {
      const pair = [c.from!.deviceId, c.to!.deviceId].sort().join('|');
      const n = pairCount.get(pair) ?? 0;
      pairCount.set(pair, n + 1);
      const fam = cableFamily(project, c);
      const color = colorBy === 'jacket' ? jacketHex(c.color, c.colorName) ?? '#64748b' : colorBy === 'zone' ? project.zones[project.devices[c.from!.deviceId]?.zoneId ?? '']?.color ?? '#64748b' : familyColor(fam);
      return {
        id: c.id,
        type: 'cable' as const,
        source: c.from!.deviceId,
        sourceHandle: c.from!.portId,
        target: c.to!.deviceId,
        targetHandle: c.to!.portId,
        selected: selection.cables.includes(c.id),
        zIndex: 1,
        data: { cableId: c.id, color, label: `${c.number}${c.lengthM ? ` · ${c.lengthM}m` : ''}`, kind: c.kind, severity: cableSev.get(c.id), status: c.status, offset: (n % 5) * 8 },
      };
    });
  }, [visibleCables, project, colorBy, selection.cables, cableSev]);

  // ---------------------------------------------------------------- handlers
  const onNodesChange = useCallback((changes: NodeChange[]) => {
    setNodes((nds) => applyNodeChanges(changes.filter((c) => !('id' in c) || !String(c.id).startsWith('zone:')), nds as Node[]) as DeviceNodeType[]);
  }, []);

  const onNodeDragStop = useCallback(
    (_: unknown, _n: Node, dragged: Node[]) => {
      update((p) => {
        for (const n of dragged) if (p.devices[n.id]) p.devices[n.id].position = { x: Math.round(n.position.x), y: Math.round(n.position.y) };
      });
    },
    [update],
  );

  const onConnect = useCallback(
    (c: Connection) => {
      if (!c.sourceHandle || !c.targetHandle) return;
      const id = connect({ deviceId: c.source, portId: c.sourceHandle }, { deviceId: c.target, portId: c.targetHandle });
      if (id) select({ cables: [id] });
    },
    [connect, select],
  );

  const onSelectionChange = useCallback(({ nodes: ns, edges: es }: OnSelectionChangeParams) => {
    const devices = ns.filter((n) => n.type === 'device').map((n) => n.id);
    const cables = es.map((e) => e.id);
    const cur = useStore.getState().selection;
    if (devices.join() === cur.devices.join() && cables.join() === cur.cables.join()) return;
    useStore.getState().select({ devices, cables });
  }, []);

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

  const empty = !Object.keys(project.devices).length;

  return (
    <div className="canvas-wrap" ref={wrapper} onDragOver={(e) => e.preventDefault()} onDrop={onDrop}>
      <ReactFlow
        nodes={allNodes}
        edges={edges as Edge[]}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        onNodesChange={onNodesChange}
        onNodeDragStop={onNodeDragStop}
        onConnect={onConnect}
        onSelectionChange={onSelectionChange}
        onDelete={onDelete}
        onPaneClick={() => select({})}
        isValidConnection={(c) => !(c.source === c.target && c.sourceHandle === c.targetHandle)}
        connectionMode={ConnectionMode.Loose}
        connectionRadius={28}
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
        <MiniMap position="bottom-left" pannable zoomable nodeColor={(n) => (n.type === 'zone' ? 'transparent' : (n.data as DeviceNodeData).zoneColor ?? '#475569')} maskColor="rgba(2,6,23,.7)" style={{ background: '#0f172a' }} />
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
          <select value={colorBy} onChange={(e) => setColorBy(e.target.value as ColorBy)} title="Cable colours">
            <option value="signal">Colour: signal</option>
            <option value="jacket">Colour: cable jacket</option>
            <option value="zone">Colour: zone</option>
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
          <div>
            <span className="ln solid" /> cable
          </div>
          <div>
            <span className="ln dotted" /> plugged direct / adapter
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
              Click <b>Add device</b> (top bar) and type what is printed on the equipment - e.g. <i>ALLEN &amp; HEATH ZED2402 MIXER S/NO. Z242X-01001330</i>. Known items are added instantly; anything else is researched by AI in the background (ports, power, dimensions, regional SKU).
            </p>
            <p>Or drag a generic item from the library on the left, paste a whole equipment list with <b>Import list</b>, or ask the assistant.</p>
            <p>Then drag from a port dot to another port to draw a cable.</p>
          </Panel>
        )}
      </ReactFlow>
    </div>
  );
}
