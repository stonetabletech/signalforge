/**
 * A cable end that is not plugged into a device, drawn on the schematic as a small plug:
 * - drag the plug to move it, or drop it on a port / another free end to plug it in;
 * - drag from the dot on its tip to plug a new cable into it (e.g. the next 10 m XLR);
 * - click it to see and change its connector.
 * Two ends plugged into each other are drawn as one joint.
 */
import { memo } from 'react';
import { Handle, Position, type Node, type NodeProps } from '@xyflow/react';
import { getConnector } from '@signalforge/core';
import { SEVERITY_COLOR } from '../lib/colors';

export const END_SIZE = { w: 30, h: 18 };
export const JOINT_SIZE = { w: 44, h: 18 };

export type CableEndNodeData = {
  /** 'end' = one free end, 'joint' = two ends plugged together. */
  joint: boolean;
  /** Cable end refs as "cableId:from|to" (one, or two for a joint). */
  ends: string[];
  connectors: (string | undefined)[];
  color: string;
  /** Side the cable comes in from (single end) - its tip points the other way. */
  cableSide: 'left' | 'right';
  label: string;
  title: string;
  problem?: 'error' | 'warning';
  /** Hovering over something it can plug into while being dragged. */
  snap?: boolean;
  /** Drawn as an adapter end (squarer). */
  adapter?: boolean;
};
export type CableEndNodeType = Node<CableEndNodeData, 'end'>;

function Plug({ connector, color, side }: { connector?: string; color: string; side: 'left' | 'right' }) {
  const g = getConnector(connector)?.gender;
  // Male: solid body with pins sticking out of the tip. Female: hollow mouth. Unknown: dashed.
  return (
    <span className={`cplug ${g ?? 'unknown'} tip-${side === 'left' ? 'right' : 'left'}`} style={{ borderColor: color, background: g === 'male' ? color : undefined }}>
      {g === 'male' && <span className="pins" style={{ background: color }} />}
    </span>
  );
}

export const CableEndNode = memo(function CableEndNode({ data, selected }: NodeProps<CableEndNodeType>) {
  const outline = data.snap ? '#22c55e' : data.problem ? SEVERITY_COLOR[data.problem] : undefined;
  if (data.joint) {
    return (
      <div className={`cend joint${selected ? ' sel' : ''}`} title={data.title} style={{ width: JOINT_SIZE.w, height: JOINT_SIZE.h, outlineColor: outline }}>
        <Handle type="source" id="c0" position={Position.Left} className="cend-h hidden" isConnectable={false} />
        <Plug connector={data.connectors[0]} color={data.color} side="left" />
        <Plug connector={data.connectors[1]} color={data.color} side="right" />
        <Handle type="source" id="c1" position={Position.Right} className="cend-h hidden" isConnectable={false} />
        {data.problem === 'error' && <span className="cend-bang">!</span>}
      </div>
    );
  }
  const cablePos = data.cableSide === 'left' ? Position.Left : Position.Right;
  const tipPos = data.cableSide === 'left' ? Position.Right : Position.Left;
  return (
    <div className={`cend${selected ? ' sel' : ''}${data.adapter ? ' adapter' : ''}`} title={data.title} style={{ width: END_SIZE.w, height: END_SIZE.h, outlineColor: outline }}>
      <Handle type="source" id="c" position={cablePos} className="cend-h hidden" isConnectable={false} />
      <Plug connector={data.connectors[0]} color={data.color} side={data.cableSide} />
      <Handle type="source" id="tip" position={tipPos} className="cend-h tip" style={{ borderColor: data.color }} title="Drag from here to plug another cable into this end" />
      <span className={`cend-label ${data.cableSide === 'left' ? 'r' : 'l'}`}>{data.label}</span>
    </div>
  );
});
