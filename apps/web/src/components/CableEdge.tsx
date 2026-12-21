import { memo } from 'react';
import { BaseEdge, EdgeLabelRenderer, Position, getSmoothStepPath, type Edge, type EdgeProps } from '@xyflow/react';
import { Copy, Trash2 } from 'lucide-react';
import type { CableEndKey } from '@signalforge/core';
import { useStore } from '../store';
import { SEVERITY_COLOR } from '../lib/colors';

export type CableEdgeData = {
  cableId: string;
  color: string;
  label: string;
  kind: 'cable' | 'adapter' | 'direct' | 'wireless';
  severity?: 'error' | 'warning' | 'info';
  status: string;
  offset: number;
  /** Short connector names for each end ("XLR female"), shown when the cable is selected. */
  ends?: { from: string; to: string };
  /** Which ends are plugged into device ports (those get a clickable chip when selected). */
  onDevice?: { from: boolean; to: boolean };
  /** The cable's own colour code (shown as a dot on its label; never changes the line). */
  colorCode?: string;
};
export type CableEdgeType = Edge<CableEdgeData, 'cable'>;

const OUT: Record<Position, [number, number]> = {
  [Position.Left]: [-1, 0],
  [Position.Right]: [1, 0],
  [Position.Top]: [0, -1],
  [Position.Bottom]: [0, 1],
};

/** Put an end chip just outside the port, beside the wire (not over the port's name or the line). */
function chipTransform(x: number, y: number, dx: number, dy: number) {
  if (dx > 0) return `translate(0, -100%) translate(${x + 8}px, ${y - 3}px)`;
  if (dx < 0) return `translate(-100%, -100%) translate(${x - 8}px, ${y - 3}px)`;
  return `translate(4px, ${dy > 0 ? '0' : '-100%'}) translate(${x}px, ${y + dy * 8}px)`;
}

export const CableEdge = memo(function CableEdge({ id, sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, data, selected }: EdgeProps<CableEdgeType>) {
  const [path, lx, ly] = getSmoothStepPath({ sourceX, sourceY, sourcePosition, targetX, targetY, targetPosition, borderRadius: 10, offset: 18 + (data?.offset ?? 0) });
  const color = data?.color ?? '#94a3b8';
  const adapter = data?.kind === 'adapter';
  const dash = data?.kind === 'wireless' ? '7 5' : data?.kind === 'direct' ? '2 4' : data?.status === 'planned' ? '10 4' : undefined;
  const sev = data?.severity && data.severity !== 'info' ? SEVERITY_COLOR[data.severity] : undefined;
  const width = adapter ? (selected ? 6 : 4.5) : selected ? 3.5 : 2;
  const selectEnd = (end: CableEndKey) => (e: React.MouseEvent) => {
    e.stopPropagation();
    if (data) useStore.getState().select({ cables: [data.cableId], ends: [{ cableId: data.cableId, end }] });
  };
  const chip = (end: CableEndKey) => {
    const [x, y, pos] = end === 'from' ? [sourceX, sourceY, sourcePosition] : [targetX, targetY, targetPosition];
    const [dx, dy] = OUT[pos] ?? [1, 0];
    const text = data?.ends?.[end];
    return (
      <div
        key={end}
        className="edge-end nodrag nopan"
        style={{ transform: chipTransform(x, y, dx, dy), borderColor: color }}
        title={`End ${end === 'from' ? 'A' : 'B'}: ${text ?? 'connector not set'} - click to see or change it`}
        onClick={selectEnd(end)}
      >
        {end === 'from' ? 'A' : 'B'} · {text ?? '?'}
      </div>
    );
  };
  return (
    <>
      {sev && <BaseEdge id={`${id}-halo`} path={path} style={{ stroke: sev, strokeWidth: selected ? 9 : 6, opacity: 0.35 }} />}
      <BaseEdge
        id={id}
        path={path}
        interactionWidth={18}
        style={{ stroke: color, strokeWidth: width, strokeDasharray: dash, strokeLinecap: adapter ? 'round' : undefined, filter: selected ? 'drop-shadow(0 0 3px rgba(255,255,255,.6))' : undefined }}
      />
      {data && (
        <EdgeLabelRenderer>
          {data.label && (
            <div
              className={`edge-label nodrag nopan${selected ? ' sel' : ''}${adapter ? ' adapter' : ''}`}
              style={{ transform: `translate(-50%, -50%) translate(${lx}px, ${ly}px)`, borderColor: sev ?? color }}
              onClick={(e) => {
                e.stopPropagation();
                useStore.getState().select({ cables: [data.cableId] });
              }}
            >
              {data.colorCode && <span className="cc-dot" style={{ background: data.colorCode }} />}
              {data.label}
            </div>
          )}
          {selected && (
            <div className="edge-actions nodrag nopan" style={{ transform: `translate(-50%, 0) translate(${lx}px, ${ly + 14}px)` }}>
              <button className="small" title="Make a copy of this cable (new ID, ends free)" onClick={(e) => (e.stopPropagation(), useStore.getState().duplicateCables([data.cableId]))}>
                <Copy size={12} /> Duplicate
              </button>
              <button className="small danger" title="Delete this cable" onClick={(e) => (e.stopPropagation(), useStore.getState().deleteSelection())}>
                <Trash2 size={12} /> Delete
              </button>
            </div>
          )}
          {selected && data.onDevice?.from && chip('from')}
          {selected && data.onDevice?.to && chip('to')}
        </EdgeLabelRenderer>
      )}
    </>
  );
});
