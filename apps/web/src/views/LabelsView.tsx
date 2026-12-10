import { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import { Printer } from 'lucide-react';
import { FAMILY_INFO, cableFamily, getPort, sortedCables, sortedDevices, type Project } from '@signalforge/core';
import { useStore } from '../store';
import { familyColor, jacketHex } from '../lib/colors';

type Kind = 'cables' | 'devices';

function useQr(texts: string[], enabled: boolean) {
  const [map, setMap] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    void (async () => {
      const out: Record<string, string> = {};
      for (const t of texts) out[t] = await QRCode.toDataURL(t, { margin: 0, width: 120, errorCorrectionLevel: 'M' });
      if (!cancelled) setMap(out);
    })();
    return () => {
      cancelled = true;
    };
  }, [texts, enabled]);
  return map;
}

export function LabelsView() {
  const project = useStore((s) => s.project)!;
  const selection = useStore((s) => s.selection);
  const [kind, setKind] = useState<Kind>('cables');
  const [qr, setQr] = useState(true);
  const [onlySel, setOnlySel] = useState(false);
  const [size, setSize] = useState<'small' | 'large'>('small');

  const cables = useMemo(() => sortedCables(project).filter((c) => c.kind === 'cable' && (!onlySel || selection.cables.includes(c.id))), [project, onlySel, selection.cables]);
  const devices = useMemo(() => sortedDevices(project).filter((d) => !onlySel || selection.devices.includes(d.id)), [project, onlySel, selection.devices]);
  const qrTexts = useMemo(() => (kind === 'cables' ? cables.map((c) => `${project.name} | cable ${c.number}`) : devices.map((d) => `${project.name} | ${d.tag}${d.serialNumber ? ' | S/N ' + d.serialNumber : ''}`)), [kind, cables, devices, project.name]);
  const qrs = useQr(qrTexts, qr);

  return (
    <div className="page labels-page">
      <div className="page-head no-print">
        <h2>Labels</h2>
        <div className="seg small">
          <button className={kind === 'cables' ? 'on' : ''} onClick={() => setKind('cables')}>
            Cable labels ({cables.length})
          </button>
          <button className={kind === 'devices' ? 'on' : ''} onClick={() => setKind('devices')}>
            Equipment labels ({devices.length})
          </button>
        </div>
        <label className="small">
          <input type="checkbox" checked={qr} onChange={(e) => setQr(e.target.checked)} /> QR codes
        </label>
        <label className="small">
          <input type="checkbox" checked={onlySel} onChange={(e) => setOnlySel(e.target.checked)} /> only selected
        </label>
        <select value={size} onChange={(e) => setSize(e.target.value as 'small' | 'large')}>
          <option value="small">Small (wrap-around)</option>
          <option value="large">Large (flag)</option>
        </select>
        <span className="grow" />
        <button className="primary" onClick={() => window.print()}>
          <Printer size={14} /> Print / Save as PDF
        </button>
      </div>
      <p className="muted small no-print">Cable labels print twice - stick one at each end. Each shows the cable ID, where both ends go, and a colour band for the signal type. Print on sticker paper, or use "Save as PDF" in the print dialog.</p>
      <div className={`label-sheet ${size}`}>
        {kind === 'cables'
          ? cables.flatMap((c) => {
              const fam = cableFamily(project, c);
              const text = `${project.name} | cable ${c.number}`;
              return [0, 1].map((end) => <CableLabel key={`${c.id}-${end}`} project={project} cableId={c.id} end={end} band={familyColor(fam)} famName={FAMILY_INFO[fam].name} qr={qr ? qrs[text] : undefined} />);
            })
          : devices.map((d) => {
              const m = project.models[d.modelId];
              const text = `${project.name} | ${d.tag}${d.serialNumber ? ' | S/N ' + d.serialNumber : ''}`;
              return (
                <div key={d.id} className="label dev-label" style={{ borderLeftColor: project.zones[d.zoneId ?? '']?.color ?? '#64748b' }}>
                  <div className="label-text">
                    <div className="label-big">{d.tag}</div>
                    <div>{d.name ?? `${m?.manufacturer ?? ''} ${m?.model ?? ''}`}</div>
                    <div className="label-small">
                      {m?.manufacturer} {m?.model}
                      {d.serialNumber ? ` · S/N ${d.serialNumber}` : ''}
                    </div>
                    <div className="label-small">{project.zones[d.zoneId ?? '']?.name ?? ''}</div>
                  </div>
                  {qr && qrs[text] && <img src={qrs[text]} alt="" className="label-qr" />}
                </div>
              );
            })}
      </div>
    </div>
  );
}

function CableLabel({ project, cableId, end, band, famName, qr }: { project: Project; cableId: string; end: number; band: string; famName: string; qr?: string }) {
  const c = project.cables[cableId];
  const endName = (e: typeof c.from) => (e ? `${project.devices[e.deviceId]?.tag ?? '?'} ${getPort(project, e.deviceId, e.portId)?.name ?? ''}` : '-');
  const here = end === 0 ? c.from : c.to;
  const there = end === 0 ? c.to : c.from;
  const jacket = jacketHex(c.color, c.colorName);
  return (
    <div className="label cable-label">
      <div className="label-band" style={{ background: band }} title={famName} />
      <div className="label-text">
        <div className="label-big">{c.number}</div>
        <div className="label-small">
          THIS END: {endName(here)}
          <br />
          OTHER END: {endName(there)}
        </div>
        {c.label && <div className="label-small">{c.label}</div>}
        <div className="label-small">
          {c.lengthM ? `${c.lengthM} m · ` : ''}
          {c.colorName ?? ''}
          {jacket && <span className="swatch sm" style={{ background: jacket }} />}
        </div>
      </div>
      {qr && <img src={qr} alt="" className="label-qr" />}
    </div>
  );
}
