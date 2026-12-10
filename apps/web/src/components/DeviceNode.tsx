import { memo, useEffect } from 'react';
import { Handle, Position, useUpdateNodeInternals, type Node, type NodeProps } from '@xyflow/react';
import { AlertTriangle, Loader2, XCircle, Zap } from 'lucide-react';
import {
  connectorName, getCategory, getConnector, getDevicePorts, getSignal, signalFamily, type PanelFace, type ResolvedPort, type SignalFamily,
} from '@signalforge/core';
import { useStore } from '../store';
import { familyColor, SEVERITY_COLOR } from '../lib/colors';
import { useUploadUrl } from '../lib/uploads';

export type DeviceNodeData = {
  deviceId: string;
  connected: Record<string, number>;
  portIssues: Record<string, 'error' | 'warning'>;
  severity?: 'error' | 'warning' | 'info';
  family: SignalFamily | 'all';
  zoneColor?: string;
  dim?: boolean;
};
export type DeviceNodeType = Node<DeviceNodeData, 'device'>;

const FACES: PanelFace[] = ['front', 'rear', 'top', 'bottom', 'left', 'right'];

function portTitle(p: ResolvedPort, label?: string) {
  const sig = getSignal(p.signal);
  return `${p.name}${label ? ` - ${label}` : ''}\n${p.direction.toUpperCase()} · ${sig.name}${p.altSignals?.length ? ` (+${p.altSignals.map((s) => getSignal(s).short).join(', ')})` : ''}\n${connectorName(p.connector)}${p.channels && p.channels > 1 ? ` · ${p.channels} ch` : ''}${p.phantom ? ' · +48V' : ''}${p.captive ? ' · captive lead' : ''}${p.power?.voltage ? ` · ${p.power.voltage} V${p.power.current ? ' ' + p.power.current + ' A' : ''}` : ''}${p.notes ? '\n' + p.notes : ''}`;
}

function PortRow({ p, side, used, issue, label }: { p: ResolvedPort; side: 'left' | 'right'; used: number; issue?: 'error' | 'warning'; label?: string }) {
  const color = familyColor(signalFamily(p.signal));
  return (
    <div className={`pr pr-${side}${used ? ' used' : ''}`} title={portTitle(p, label)}>
      <Handle type="source" id={p.id} position={side === 'left' ? Position.Left : Position.Right} className="ph" style={{ background: used ? color : 'var(--bg)', borderColor: issue ? SEVERITY_COLOR[issue] : color }} />
      <span className="pr-name">{label || p.name}</span>
      <span className="pr-conn">{getSignal(p.signal).short}</span>
    </div>
  );
}

function glyph(connector: string) {
  const c = getConnector(connector);
  const shape = c?.shape ?? 'round';
  return shape;
}

export const DeviceNode = memo(function DeviceNode({ id, data, selected }: NodeProps<DeviceNodeType>) {
  const device = useStore((s) => s.project?.devices[data.deviceId]);
  const model = useStore((s) => (device ? s.project?.models[device.modelId] : undefined));
  const project = useStore.getState().project;
  const updateInternals = useUpdateNodeInternals();
  const mode = device?.display?.mode ?? 'block';
  const face = device?.display?.face ?? 'front';
  const hideUnused = !!device?.display?.hideUnused;
  const photoSrc = useUploadUrl(mode === 'panel' ? model?.images?.find((i) => i.face === face)?.url : undefined);

  const allPorts = device && project ? getDevicePorts(project, device) : [];
  const visible = allPorts.filter((p) => (data.family === 'all' || signalFamily(p.signal) === data.family || data.connected[p.id]) && (!hideUnused || data.connected[p.id]));
  const portSig = visible.map((p) => p.id).join(',') + mode + face;
  useEffect(() => updateInternals(id), [portSig, id, updateInternals]);

  if (!device) return null;
  const cat = getCategory(model?.category);
  const pending = model?.research?.status === 'pending';
  const failed = model?.research?.status === 'failed';
  const header = (
    <div className="dn-head" style={{ borderTopColor: data.zoneColor ?? 'transparent' }}>
      <div className="dn-title">
        <b>{device.tag}</b>
        {device.name ? <span className="dn-name">{device.name}</span> : null}
        <span className="dn-badges">
          {pending && <Loader2 size={13} className="spin" aria-label="Researching" />}
          {failed && <XCircle size={13} color={SEVERITY_COLOR.error} aria-label="Research failed" />}
          {data.severity === 'error' && <AlertTriangle size={13} color={SEVERITY_COLOR.error} />}
          {data.severity === 'warning' && <AlertTriangle size={13} color={SEVERITY_COLOR.warning} />}
          {device.status !== 'active' && <span className={`pill st-${device.status}`}>{device.status}</span>}
        </span>
      </div>
      <div className="dn-sub" title={model?.description}>
        {model ? `${model.manufacturer} ${model.model}` : 'Unknown model'} · {cat.name}
      </div>
    </div>
  );

  if (pending && !allPorts.length) {
    return (
      <div className={`dn${selected ? ' sel' : ''}${data.dim ? ' dim' : ''}`}>
        {header}
        <div className="dn-research">
          <Loader2 size={14} className="spin" /> Looking up ports, power and dimensions…
        </div>
      </div>
    );
  }

  if (mode === 'panel') {
    const W = 380;
    const dims = model?.dimensions;
    const ratio = dims?.widthMm && dims?.heightMm ? dims.heightMm / dims.widthMm : 0.25;
    const H = Math.max(70, Math.min(320, W * (face === 'top' || face === 'bottom' ? (dims?.depthMm && dims.widthMm ? dims.depthMm / dims.widthMm : 0.6) : ratio)));
    const onFace = visible.filter((p) => (p.layout?.face ?? 'rear') === face);
    const others = visible.filter((p) => (p.layout?.face ?? 'rear') !== face);
    const photo = model?.images?.find((i) => i.face === face);
    const faces = FACES.filter((f) => allPorts.some((p) => (p.layout?.face ?? 'rear') === f) || f === 'front' || f === 'rear');
    return (
      <div className={`dn dn-panel${selected ? ' sel' : ''}${data.dim ? ' dim' : ''}`} style={{ width: W + 2 }}>
        {header}
        <div className="dn-faces nodrag">
          {faces.map((f) => (
            <button
              key={f}
              className={f === face ? 'on' : ''}
              onClick={() => useStore.getState().update((p) => {
                const d = p.devices[device.id];
                d.display = { ...(d.display ?? {}), face: f };
              })}
            >
              {f}
            </button>
          ))}
        </div>
        <div className="panel-face" style={{ height: H, backgroundImage: photo && photoSrc ? `url(${photoSrc})` : undefined }}>
          {onFace.map((p) => {
            const color = familyColor(signalFamily(p.signal));
            const used = data.connected[p.id];
            const x = (p.layout?.x ?? 0.5) * W;
            const y = (p.layout?.y ?? 0.5) * H;
            return (
              <div key={p.id} className={`pp pp-${glyph(p.connector)}${used ? ' used' : ''}`} style={{ left: x, top: y, borderColor: data.portIssues[p.id] ? SEVERITY_COLOR[data.portIssues[p.id]] : color, background: used ? color : undefined }} title={portTitle(p, device.portLabels?.[p.id])}>
                <Handle type="source" id={p.id} position={p.direction === 'in' ? Position.Top : Position.Bottom} className="ph ph-panel" />
                <span className="pp-label">{device.portLabels?.[p.id] || p.name}</span>
              </div>
            );
          })}
          {!onFace.length && <div className="panel-empty">No ports on the {face}</div>}
        </div>
        {others.length > 0 && (
          <div className="panel-others">
            {others.map((p) => (
              <span key={p.id} className={`chip${data.connected[p.id] ? ' used' : ''}`} style={{ borderColor: familyColor(signalFamily(p.signal)) }} title={portTitle(p, device.portLabels?.[p.id])}>
                <Handle type="source" id={p.id} position={Position.Bottom} className="ph ph-chip" />
                {(p.layout?.face ?? '?').slice(0, 1).toUpperCase()}: {device.portLabels?.[p.id] || p.name}
              </span>
            ))}
          </div>
        )}
      </div>
    );
  }

  const inputs = visible.filter((p) => p.direction === 'in');
  const outputs = visible.filter((p) => p.direction !== 'in');
  const hidden = allPorts.length - visible.length;
  const pw = model?.power;
  return (
    <div className={`dn${selected ? ' sel' : ''}${data.dim ? ' dim' : ''}`}>
      {header}
      <div className="dn-ports">
        <div className="dn-col">
          {inputs.map((p) => (
            <PortRow key={p.id} p={p} side="left" used={data.connected[p.id] ?? 0} issue={data.portIssues[p.id]} label={device.portLabels?.[p.id]} />
          ))}
        </div>
        <div className="dn-col">
          {outputs.map((p) => (
            <PortRow key={p.id} p={p} side="right" used={data.connected[p.id] ?? 0} issue={data.portIssues[p.id]} label={device.portLabels?.[p.id]} />
          ))}
        </div>
      </div>
      <div className="dn-foot">
        {device.serialNumber ? <span title="Serial number">S/N {device.serialNumber}</span> : <span className="muted">no S/N</span>}
        {pw?.typicalWatts ? (
          <span title="Typical power draw">
            <Zap size={11} /> {pw.typicalWatts} W
          </span>
        ) : null}
        {hidden > 0 && <span className="muted">+{hidden} hidden</span>}
      </div>
    </div>
  );
});

export type ZoneNodeData = { name: string; color: string; count: number };
export type ZoneNodeType = Node<ZoneNodeData, 'zone'>;

export const ZoneNode = memo(function ZoneNode({ data }: NodeProps<ZoneNodeType>) {
  return (
    <div className="zone-frame" style={{ borderColor: data.color, background: `${data.color}10` }}>
      <span className="zone-label" style={{ background: data.color }}>
        {data.name} · {data.count}
      </span>
    </div>
  );
});
