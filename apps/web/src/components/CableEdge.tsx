import { memo } from 'react';
import { BaseEdge, EdgeLabelRenderer, getSmoothStepPath, type Edge, type EdgeProps } from '@xyflow/react';
import { useStore } from '../store';
import { SEVERITY_COLOR } from '../lib/colors';

export type CableEdgeData = {
  cableId: string;
  color: string;
  label: string;
  kind: 'cable' | 'direct' | 'wireless';
  severity?: 'error' | 'warning' | 'info';
  status: string;
  offset: number;
};
export type CableEdgeType = Edge<CableEdgeData, 'cable'>;

export const CableEdge = memo(function CableEdge({ id, sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, data, selected }: EdgeProps<CableEdgeType>) {
  const [path, lx, ly] = getSmoothStepPath({ sourceX, sourceY, sourcePosition, targetX, targetY, targetPosition, borderRadius: 10, offset: 18 + (data?.offset ?? 0) });
  const color = data?.color ?? '#94a3b8';
  const dash = data?.kind === 'wireless' ? '7 5' : data?.kind === 'direct' ? '2 4' : data?.status === 'planned' ? '10 4' : undefined;
  const sev = data?.severity && data.severity !== 'info' ? SEVERITY_COLOR[data.severity] : undefined;
  return (
    <>
      {sev && <BaseEdge id={`${id}-halo`} path={path} style={{ stroke: sev, strokeWidth: selected ? 9 : 6, opacity: 0.35 }} />}
      <BaseEdge id={id} path={path} interactionWidth={16} style={{ stroke: color, strokeWidth: selected ? 3.5 : 2, strokeDasharray: dash, filter: selected ? 'drop-shadow(0 0 3px rgba(255,255,255,.6))' : undefined }} />
      {data?.label && (
        <EdgeLabelRenderer>
          <div
            className={`edge-label nodrag nopan${selected ? ' sel' : ''}`}
            style={{ transform: `translate(-50%, -50%) translate(${lx}px, ${ly}px)`, borderColor: sev ?? color }}
            onClick={(e) => {
              e.stopPropagation();
              useStore.getState().select({ cables: [data.cableId] });
            }}
          >
            {data.label}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
});
