import { useMemo, useState } from 'react';
import { Camera, Loader2, Pencil, Plus, Sparkles } from 'lucide-react';
import { getCategory, searchModels, type DeviceModel } from '@signalforge/core';
import { useStore } from '../store';
import { api, splitSerial, uploadFiles, type DeviceIdentification, type Upload } from '../api';
import { CategorySelect, Field, Modal } from './ui';
import { UploadImg } from '../lib/uploads';

export function AddDeviceDialog() {
  const dlg = useStore((s) => s.dialogs.addDevice);
  const project = useStore((s) => s.project)!;
  const library = useStore((s) => s.library);
  const { closeDialog, addByQuery, addModel, select, openDialog, toast } = useStore.getState();
  const init = typeof dlg === 'object' ? dlg : {};
  const [text, setText] = useState(init.query ?? '');
  const [qty, setQty] = useState(1);
  const [zoneId, setZoneId] = useState('');
  const [name, setName] = useState('');
  const [category, setCategory] = useState('');
  const [notes, setNotes] = useState('');
  const [photos, setPhotos] = useState<Upload[]>([]);
  const [ident, setIdent] = useState<DeviceIdentification>();
  const [busy, setBusy] = useState<string>();

  const { query, serial } = splitSerial(text);
  const matches = useMemo(() => {
    if (query.trim().length < 2) return [];
    const all = [...Object.values(project.models).filter((m) => m.research?.status !== 'pending'), ...library.user, ...library.builtin];
    const seen = new Set<string>();
    return searchModels(all.filter((m) => (seen.has(m.id) ? false : (seen.add(m.id), true))), query, 8);
  }, [query, project.models, library]);

  const close = () => closeDialog('addDevice');
  const serials = serial ? [serial] : undefined;
  const common = { quantity: qty, zoneId: zoneId || undefined, name: name || undefined, serials, notes: notes || undefined, position: init.position, category: category || undefined };

  async function go(kind: 'auto' | 'research' | 'custom-ai') {
    if (!query.trim() && !photos.length) return;
    setBusy(kind);
    try {
      const ids =
        kind === 'auto'
          ? await addByQuery({ ...common, query: text })
          : await addByQuery({ ...common, query: query || ident?.search_query || 'Unknown device', imageIds: photos.map((p) => p.id), custom: kind === 'custom-ai' || undefined, notes: [notes, ident ? `Identified from photo: ${ident.manufacturer} ${ident.model}; labels: ${ident.labels_read.join('; ')}` : ''].filter(Boolean).join('\n') || undefined, force: kind === 'research' });
      select({ devices: ids });
      close();
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(undefined);
    }
  }

  function addMatch(m: DeviceModel) {
    const ids = addModel(m, common);
    select({ devices: ids });
    close();
  }

  async function onPhotos(files: FileList | null) {
    if (!files?.length) return;
    setBusy('photo');
    try {
      const ups = await uploadFiles(files);
      setPhotos((p) => [...p, ...ups]);
      const id = await api.identifyDevice([...photos, ...ups].map((u) => u.id), text || undefined);
      setIdent(id);
      const t = `${id.manufacturer && id.manufacturer !== 'Unbranded' ? id.manufacturer + ' ' : ''}${id.model}${id.serial_number ? ` S/N ${id.serial_number}` : ''}`;
      setText(t);
      setCategory(id.category);
    } catch (e) {
      toast(`Photo identification failed: ${(e as Error).message}`, 'error');
    } finally {
      setBusy(undefined);
    }
  }

  return (
    <Modal
      title="Add equipment"
      onClose={close}
      wide
      footer={
        <>
          <button onClick={() => openDialog('custom', { model: undefined })} title="Enter the ports yourself">
            <Pencil size={14} /> Build custom device
          </button>
          <span className="grow" />
          <button disabled={!!busy || (!query.trim() && !photos.length)} onClick={() => void go('research')} title="Ignore library matches and research online">
            <Sparkles size={14} /> Research with AI
          </button>
          <button className="primary" disabled={!!busy || !query.trim()} onClick={() => void go('auto')}>
            {busy === 'auto' ? <Loader2 size={14} className="spin" /> : <Plus size={14} />} Add
          </button>
        </>
      }
    >
      <Field label="What is printed on it?" hint="Brand, model and anything else on the label. Serial numbers (S/N, S/NO.) are recorded on the unit, never searched online." wide>
        <input autoFocus value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void go('auto')} placeholder="e.g. ALLEN & HEATH ZED2402 MIXER S/NO. Z242X-01001330" />
      </Field>
      {serial && (
        <p className="small">
          Model search: <b>{query}</b> · Serial number: <b>{serial}</b>
        </p>
      )}
      <div className="form-grid">
        <Field label="Quantity">
          <input type="number" min={1} max={200} value={qty} onChange={(e) => setQty(Math.max(1, parseInt(e.target.value) || 1))} />
        </Field>
        <Field label="Zone">
          <select value={zoneId} onChange={(e) => setZoneId(e.target.value)}>
            <option value="">(none)</option>
            {Object.values(project.zones).map((z) => (
              <option key={z.id} value={z.id}>
                {z.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Name / use (optional)">
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Keys DI" />
        </Field>
        <Field label="Type hint (optional)">
          <CategorySelect value={category || 'other'} onChange={setCategory} />
        </Field>
        <Field label="Notes for the researcher (optional)" wide>
          <input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. bought on Takealot 2023, black, 4 XLR outputs" />
        </Field>
      </div>

      <div className="photo-row">
        <label className="btn">
          {busy === 'photo' ? <Loader2 size={14} className="spin" /> : <Camera size={14} />} Photos (label, front, rear)
          <input type="file" accept="image/*,application/pdf" multiple hidden onChange={(e) => void onPhotos(e.target.files)} />
        </label>
        {photos.map((p) => (
          <UploadImg key={p.id} url={p.url} className="thumb" alt="" />
        ))}
        {photos.length > 0 && (
          <button disabled={!!busy} onClick={() => void go('custom-ai')} title="For no-name items: let AI build the port diagram from the photos">
            <Sparkles size={14} /> Build diagram from photos
          </button>
        )}
      </div>
      {ident && (
        <div className="callout info small">
          Photo says: <b>{ident.manufacturer} {ident.model}</b> ({getCategory(ident.category).name}, {ident.confidence} confidence){ident.serial_number ? `, S/N ${ident.serial_number}` : ''}. {ident.visible_ports.length ? `Visible: ${ident.visible_ports.join(', ')}.` : ''} {ident.notes}
        </div>
      )}

      {matches.length > 0 && (
        <>
          <h4>Already known - click to use</h4>
          <div className="match-list">
            {matches.map((m) => (
              <button key={m.id} className="match" onClick={() => addMatch(m)}>
                <b>
                  {m.manufacturer} {m.model}
                </b>
                <span className="muted small">
                  {getCategory(m.category).name} · {m.ports.length} ports · {m.origin === 'builtin' ? 'generic template' : m.origin}
                </span>
              </button>
            ))}
          </div>
        </>
      )}
      <p className="muted small">
        Not in the list? <b>Add</b> creates the device now and AI researches it in the background - ports, layout, power draw, dimensions, weight and the South African SKU. You can keep drawing meanwhile.
      </p>
    </Modal>
  );
}
