/**
 * "+ Add item -> Add cable / Add adapter": build the cable or adapter you have in your
 * hand - connector gender and type on each end, length, colour code - and drop it on
 * the schematic with its ends free, ready to plug into devices or into other cables.
 */
import { useMemo, useState } from 'react';
import { ArrowLeftRight, Cable as CableIcon, Plug } from 'lucide-react';
import {
  CABLE_TYPES, connectorName, createCableChain, familyOfConnector, createLooseCable, getCableType, getConnector, getSignal, suggestCableType, type Cable, type CableStatus,
} from '@signalforge/core';
import { useStore } from '../store';
import { familyColor, JACKET_COLORS, nearestColorName } from '../lib/colors';
import { placementPoint } from '../lib/schematicBridge';
import { ConnectorEndPicker } from './ConnectorPicker';
import { Field, Modal, num } from './ui';

type Unit = 'm' | 'cm' | 'ft' | 'in';
const TO_METRES: Record<Unit, number> = { m: 1, cm: 0.01, ft: 0.3048, in: 0.0254 };

const CABLE_PRESETS: { name: string; a: string; b: string; type?: string }[] = [
  { name: 'XLR mic cable', a: 'xlr3-f', b: 'xlr3-m', type: 'xlr-mic' },
  { name: '1/4" TRS (balanced)', a: 'jack-6.35-trs-m', b: 'jack-6.35-trs-m', type: 'trs-balanced' },
  { name: '1/4" TS (instrument)', a: 'jack-6.35-ts-m', b: 'jack-6.35-ts-m', type: 'ts-instrument' },
  { name: '1/4" TRS to XLR male', a: 'jack-6.35-trs-m', b: 'xlr3-m', type: 'trs-xlr' },
  { name: '3.5 mm aux', a: 'jack-3.5-trs-m', b: 'jack-3.5-trs-m', type: 'aux-3.5' },
  { name: 'RCA', a: 'rca-m', b: 'rca-m', type: 'rca-audio' },
  { name: 'speakON', a: 'speakon-cable', b: 'speakon-cable', type: 'speaker' },
  { name: 'HDMI', a: 'hdmi-a-m', b: 'hdmi-a-m', type: 'hdmi' },
  { name: 'Network (Cat6)', a: 'rj45-m', b: 'rj45-m', type: 'cat6' },
  { name: 'USB-A to USB-B', a: 'usb-a-m', b: 'usb-b-m', type: 'usb2' },
  { name: 'Kettle lead', a: 'sans164-1-plug', b: 'iec-c13', type: 'iec-lead' },
  { name: 'Extension lead', a: 'sans164-1-plug', b: 'sans164-1-socket', type: 'extension' },
];

const ADAPTER_PRESETS: { name: string; a: string; b: string }[] = [
  { name: 'XLR female to 1/4" TRS male', a: 'xlr3-f', b: 'jack-6.35-trs-m' },
  { name: 'XLR male to 1/4" TRS female', a: 'xlr3-m', b: 'jack-6.35-f' },
  { name: 'XLR female-female (gender changer)', a: 'xlr3-f', b: 'xlr3-f' },
  { name: 'XLR male-male (gender changer)', a: 'xlr3-m', b: 'xlr3-m' },
  { name: '1/4" female to 3.5 mm male', a: 'jack-6.35-f', b: 'jack-3.5-trs-m' },
  { name: '3.5 mm female to 1/4" male', a: 'jack-3.5-f', b: 'jack-6.35-trs-m' },
  { name: 'RCA female to 1/4" TS male', a: 'rca-f', b: 'jack-6.35-ts-m' },
  { name: 'HDMI coupler (female-female)', a: 'hdmi-a-f', b: 'hdmi-a-f' },
  { name: 'RJ45 coupler', a: 'rj45-f', b: 'rj45-f' },
  { name: 'USB-C to USB-A female', a: 'usb-c-m', b: 'usb-a-f' },
];

/** The signal both connectors usually carry (for picking the cable type and line colour). */
function guessSignal(a?: string, b?: string): string | undefined {
  const sa = getConnector(a)?.typicalSignals ?? [];
  const sb = getConnector(b)?.typicalSignals ?? [];
  return sa.find((s) => sb.includes(s)) ?? sa[0] ?? sb[0];
}

export function CableBuilderDialog({ kind }: { kind: 'cable' | 'adapter' }) {
  const project = useStore((s) => s.project)!;
  const { update, closeDialog, select, setView, toast } = useStore.getState();
  const isAdapter = kind === 'adapter';
  const [a, setA] = useState<string | undefined>();
  const [b, setB] = useState<string | undefined>();
  const [length, setLength] = useState('');
  const [unit, setUnit] = useState<Unit>('m');
  const [typeId, setTypeId] = useState<string>(''); // '' = automatic
  const [label, setLabel] = useState('');
  const [color, setColor] = useState<{ hex?: string; name?: string }>({});
  const [qty, setQty] = useState(1);
  const [chain, setChain] = useState(false);
  const [status, setStatus] = useState<CableStatus>('active');
  const [make, setMake] = useState('');
  const [notes, setNotes] = useState('');
  const close = () => closeDialog('cableBuilder');

  const signal = useMemo(() => guessSignal(a, b), [a, b]);
  const autoType = useMemo(() => (a || b ? suggestCableType(signal, a, b) : undefined), [signal, a, b]);
  const effectiveType = typeId || autoType;
  const lineColor = signal ? familyColor(getSignal(signal).family) : '#64748b';
  const lengthM = num(length) != null ? +(num(length)! * TO_METRES[unit]).toFixed(3) : undefined;
  const ct = getCableType(effectiveType);
  const tooLong = !isAdapter && ct?.maxLengthM && lengthM && (chain ? lengthM * qty : lengthM) > ct.maxLengthM;
  const sharesSignal = !a || !b || (getConnector(a)?.typicalSignals ?? []).some((s) => getConnector(b)?.typicalSignals.includes(s));
  const ready = !!a && !!b;

  function add() {
    if (!ready) return;
    const at = placementPoint(project, isAdapter ? 90 : chain && qty > 1 ? qty * 200 : 220);
    const ids: string[] = [];
    let numbers: string[] = [];
    update((p) => {
      const opts = {
        kind,
        fromConnector: a,
        toConnector: b,
        cableTypeId: isAdapter ? 'adapter' : effectiveType,
        lengthM: isAdapter ? undefined : lengthM,
        label: label.trim() || undefined,
        color: color.hex,
        colorName: color.name,
        status,
        notes: notes.trim() || undefined,
        manufacturer: make.trim() || undefined,
      } as const;
      let made: Cable[];
      if (!isAdapter && chain && qty > 1) made = createCableChain(p, { ...opts, at, count: qty, span: 200 });
      else made = Array.from({ length: Math.max(1, qty) }, (_, i) => createLooseCable(p, { ...opts, at: { x: at.x, y: at.y + i * 50 } }));
      ids.push(...made.map((c) => c.id));
      numbers = made.map((c) => c.number);
    });
    select({ cables: ids });
    setView('schematic');
    toast(`${isAdapter ? 'Adapter' : 'Cable'}${numbers.length > 1 ? 's' : ''} ${numbers.join(', ')} added to the schematic. Drag ${numbers.length > 1 ? 'their' : 'its'} plug${isAdapter ? 's' : ' ends'} onto ports or onto other cable ends.`, 'ok');
    close();
  }

  const presets = isAdapter ? ADAPTER_PRESETS : CABLE_PRESETS;
  const plug = (conn: string | undefined, side: 'a' | 'b') => {
    const g = getConnector(conn)?.gender;
    return <span className={`cb-plug ${side} ${g ?? 'none'}`} style={{ borderColor: lineColor, background: g === 'male' ? lineColor : undefined }} title={conn ? connectorName(conn) : 'Not chosen yet'} />;
  };

  return (
    <Modal
      title={
        <>
          {isAdapter ? <Plug size={18} /> : <CableIcon size={18} />} Add new {isAdapter ? 'adapter' : 'cable'}
        </>
      }
      onClose={close}
      wide="xl"
      footer={
        <>
          <span className="muted small grow">
            {ready ? (
              <>
                {qty > 1 ? `${qty} × ` : ''}
                {connectorName(a)} → {connectorName(b)}
                {!isAdapter && lengthM ? `, ${lengthM} m` : ''}
                {!isAdapter && chain && qty > 1 && lengthM ? ` (one ${+(lengthM * qty).toFixed(2)} m run)` : ''}
              </>
            ) : (
              'Choose the connector on each end.'
            )}
          </span>
          <button onClick={close}>Cancel</button>
          <button className="primary big" disabled={!ready} onClick={add}>
            Add {qty > 1 ? `${qty} ${isAdapter ? 'adapters' : 'cables'}` : isAdapter ? 'adapter' : 'cable'}
          </button>
        </>
      }
    >
      <div className="cb-presets">
        <span className="muted small">Quick start:</span>
        {presets.map((pr) => (
          <button
            key={pr.name}
            className="small"
            onClick={() => {
              setA(pr.a);
              setB(pr.b);
              if ('type' in pr && pr.type) setTypeId('');
            }}
          >
            {pr.name}
          </button>
        ))}
      </div>

      <div className={`cb-diagram${isAdapter ? ' adapter' : ''}`}>
        <div className="cb-end">
          <div className="cb-end-title">End A</div>
          <ConnectorEndPicker value={a} onChange={setA} stacked defaultCategory={familyOfConnector(b)?.family.category ?? 'audio'} />
        </div>
        <div className="cb-wire">
          {plug(a, 'a')}
          {isAdapter ? (
            <span className="cb-body" style={{ borderColor: lineColor }}>
              Adapter
            </span>
          ) : (
            <span className="cb-line" style={{ background: lineColor }} />
          )}
          {plug(b, 'b')}
          {!isAdapter && (
            <div className="cb-length">
              <span className="ep-label">Length</span>
              <input className="w70" type="number" min={0} step="any" value={length} onChange={(e) => setLength(e.target.value)} placeholder="e.g. 10" aria-label="Length" />
              <select value={unit} onChange={(e) => setUnit(e.target.value as Unit)} aria-label="Length unit">
                <option value="m">m</option>
                <option value="cm">cm</option>
                <option value="ft">ft</option>
                <option value="in">in</option>
              </select>
            </div>
          )}
          <button
            className="icon cb-swap"
            title="Swap the ends"
            onClick={() => {
              setA(b);
              setB(a);
            }}
          >
            <ArrowLeftRight size={15} />
          </button>
        </div>
        <div className="cb-end">
          <div className="cb-end-title">End B</div>
          <ConnectorEndPicker value={b} onChange={setB} stacked defaultCategory={familyOfConnector(a)?.family.category ?? 'audio'} />
        </div>
      </div>

      {!sharesSignal && (
        <p className="cb-note warn">
          {connectorName(a)} and {connectorName(b)} usually carry different kinds of signal. That is fine for a converter cable you know works; otherwise check the ends.
        </p>
      )}
      {tooLong && ct && (
        <p className="cb-note warn">
          {chain && qty > 1 ? `Joined together these make ${+(lengthM! * qty).toFixed(2)} m` : `${lengthM} m`} - longer than the recommended {ct.maxLengthM} m for a {ct.name}. {ct.notes ?? ''}
        </p>
      )}

      <div className="form-grid">
        <Field label="Name / label (optional)" wide>
          <input value={label} onChange={(e) => setLabel(e.target.value)} placeholder={isAdapter ? 'e.g. Laptop audio adapter' : 'e.g. Pulpit mic run'} />
        </Field>
        {!isAdapter && (
          <Field label="Cable type" hint={!typeId && autoType ? 'Chosen from the connectors - change it if needed.' : undefined}>
            <select value={typeId} onChange={(e) => setTypeId(e.target.value)}>
              <option value="">Automatic{autoType ? `: ${getCableType(autoType)?.name}` : ''}</option>
              {CABLE_TYPES.filter((t) => t.id !== 'adapter').map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </Field>
        )}
        <Field label="Status">
          <select value={status} onChange={(e) => setStatus(e.target.value as CableStatus)}>
            <option value="active">In use</option>
            <option value="spare">Spare (in storage)</option>
            <option value="planned">Planned / to buy</option>
            <option value="faulty">Faulty</option>
          </select>
        </Field>
        <Field label="Colour code (optional)" wide hint="For your own reference - it shows in the cable's details and does not change its line colour on the schematic.">
          <ColorCodePicker hex={color.hex} name={color.name} onChange={setColor} />
        </Field>
        <Field label="How many?">
          <input type="number" min={1} max={50} value={qty} onChange={(e) => setQty(Math.max(1, Math.min(50, Math.round(Number(e.target.value) || 1))))} />
        </Field>
        {!isAdapter && qty > 1 && (
          <Field label="Join them">
            <label className="check">
              <input type="checkbox" checked={chain} onChange={(e) => setChain(e.target.checked)} /> Plug them into each other, end to end (one long run)
            </label>
          </Field>
        )}
        <Field label="Make / model (optional)">
          <input value={make} onChange={(e) => setMake(e.target.value)} placeholder="e.g. Hybrid, Neutrik" />
        </Field>
        <Field label="Notes" wide>
          <textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </Field>
      </div>
    </Modal>
  );
}

/** Colour-code picker: common colours, any custom colour, and a name. */
export function ColorCodePicker({ hex, name, onChange }: { hex?: string; name?: string; onChange: (v: { hex?: string; name?: string }) => void }) {
  return (
    <div className="swatches">
      <button className={`swatch none${!hex && !name ? ' on' : ''}`} title="No colour code" onClick={(e) => (e.preventDefault(), onChange({}))} />
      {JACKET_COLORS.map((c) => (
        <button key={c.name} title={c.name} className={`swatch${hex?.toLowerCase() === c.hex.toLowerCase() ? ' on' : ''}`} style={{ background: c.hex }} onClick={(e) => (e.preventDefault(), onChange({ hex: c.hex, name: c.name }))} />
      ))}
      <label className="swatch custom" title="Pick any colour" style={{ background: hex && !JACKET_COLORS.some((c) => c.hex.toLowerCase() === hex.toLowerCase()) ? hex : undefined }}>
        <input
          type="color"
          value={hex && /^#[0-9a-f]{6}$/i.test(hex) ? hex : '#888888'}
          onChange={(e) => onChange({ hex: e.target.value, name: name && !JACKET_COLORS.some((c) => c.name === name) ? name : nearestColorName(e.target.value) })}
        />
      </label>
      <input className="w120" value={name ?? ''} placeholder="Colour name" onChange={(e) => onChange({ hex, name: e.target.value || undefined })} aria-label="Colour name" />
    </div>
  );
}
