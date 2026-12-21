import { useEffect, useState } from 'react';
import { CheckCircle2, Download, FileUp, FolderOpen, Loader2, Plus, Trash2, Upload as UploadIcon, Users, XCircle } from 'lucide-react';
import {
  FAMILY_INFO, SIGNAL_FAMILIES, connectorName, ensureZone, getCategory, newId, nextCableNumber, nowIso, suggestCableType, type Cable, type SignalFamily,
} from '@signalforge/core';
import { useStore } from '../store';
import { api, uploadFiles, type BomItem, type ConnectorIdentification, type TrashRow, type Upload } from '../api';
import { downloadText, safeName } from '../lib/download';
import { defaultFamilyColor, familyColor, familyColorOverrides, jacketHex } from '../lib/colors';
import { Field, Modal } from './ui';
import { UploadImg } from '../lib/uploads';

// ------------------------------------------------------------------ settings

export function SettingsDialog() {
  const settings = useStore((s) => s.settings);
  const { closeDialog, refreshSettings, toast } = useStore.getState();
  const [key, setKey] = useState('');
  const [test, setTest] = useState<{ ok: boolean; message: string }>();
  const [testing, setTesting] = useState(false);
  const [live, setLive] = useState<{ id: string; name: string }[]>([]);
  const close = () => closeDialog('settings');
  const connected = settings?.keySource !== 'none';
  // The models this key can actually use (Google adds and retires models over time).
  useEffect(() => {
    if (!connected) return setLive([]);
    void api
      .models()
      .then((r) => setLive(r.models))
      .catch(() => setLive([]));
  }, [connected, settings?.keyHint]);
  if (!settings) return null;
  const save = async (patch: Parameters<typeof api.saveSettings>[0]) => {
    try {
      useStore.setState({ settings: await api.saveSettings(patch) });
      setTest(undefined);
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };
  const runTest = async () => {
    setTesting(true);
    setTest(await api.testConnection().catch((e) => ({ ok: false, message: (e as Error).message })));
    setTesting(false);
  };
  const options = (base: { id: string; name: string }[], current: string) => {
    const seen = new Set(base.map((m) => m.id));
    const extra = live.filter((m) => !seen.has(m.id));
    const all = [...base, ...extra];
    if (!all.some((m) => m.id === current)) all.unshift({ id: current, name: current });
    return all.map((m) => (
      <option key={m.id} value={m.id}>
        {m.name === m.id ? m.id : `${m.name}${extra.includes(m) ? ` (${m.id})` : ''}`}
      </option>
    ));
  };
  return (
    <Modal title="Settings" onClose={close} wide>
      <section>
        <h4>Google Gemini (free)</h4>
        <p className="small">
          Device research, photo identification, list import, the assistant and the system review use Google's Gemini AI. It is free with any Google account - no card needed - within Google's daily limits. To connect:
        </p>
        <ol className="small">
          <li>
            Open{' '}
            <a href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer">
              aistudio.google.com/apikey
            </a>{' '}
            and sign in with your Google account.
          </li>
          <li>Click <b>Create API key</b> (the first time, accept Google's terms), then copy the key.</li>
          <li>Paste it below, click <b>Save key</b>, then <b>Test connection</b>.</li>
        </ol>
        <p className="small">
          Now using: <b>{settings.keySource === 'settings' ? `your key ending ${settings.keyHint}` : 'no key yet - AI features are off'}</b>. The key is kept only in this browser on this computer and is sent only to Google. Each computer or browser you use needs the key pasted once. On a shared computer, click <b>Remove key</b> when you finish.
        </p>
        <div className="row">
          <input type="password" className="grow" placeholder="Paste your Gemini API key" value={key} onChange={(e) => setKey(e.target.value)} autoComplete="off" />
          <button
            disabled={!key.trim()}
            onClick={() =>
              void save({ apiKey: key.trim() }).then(() => {
                setKey('');
                void runTest();
              })
            }
          >
            Save key
          </button>
          {settings.keySource === 'settings' && <button onClick={() => void save({ apiKey: null })}>Remove key</button>}
        </div>
        <div className="row">
          <button disabled={testing || !connected} onClick={() => void runTest()}>
            {testing ? <Loader2 size={14} className="spin" /> : null} Test connection
          </button>
          {test && (
            <span className={test.ok ? 'ok' : 'err'}>
              {test.ok ? <CheckCircle2 size={14} /> : <XCircle size={14} />} {test.message}
            </span>
          )}
        </div>
        <p className="muted small">
          Privacy: on Gemini's free tier Google may use what is sent to improve its products, and people may review it. SignalForge sends the make and model text you type, photos and documents you attach, and - for the assistant and the review - your device and cable list (never serial numbers). Don't attach photos of anything private. If you switch on billing for your Google AI Studio project, Google doesn't use it and the limits are higher.
        </p>
      </section>
      <section>
        <h4>Models and web search</h4>
        <div className="form-grid">
          <Field label="Main model (research, photos, assistant, review)">
            <select value={settings.model} onChange={(e) => void save({ model: e.target.value })}>
              {options(settings.models, settings.model)}
            </select>
          </Field>
          <Field label="Web search">
            <select value={settings.webSearch ? 'on' : 'off'} onChange={(e) => void save({ webSearch: e.target.value === 'on' })}>
              <option value="on">On (recommended)</option>
              <option value="off">Off - use the model's own knowledge</option>
            </select>
          </Field>
          <Field label="Search model (Google Search)">
            <select value={settings.searchModel} onChange={(e) => void save({ searchModel: e.target.value })} disabled={!settings.webSearch}>
              {options(settings.searchModels, settings.searchModel)}
            </select>
          </Field>
          <Field label="Your country (code)">
            <input defaultValue={settings.country} onBlur={(e) => void save({ country: e.target.value })} />
          </Field>
          <Field label="City (optional, helps find local shops)">
            <input defaultValue={settings.city ?? ''} onBlur={(e) => void save({ city: e.target.value })} placeholder="e.g. Durban" />
          </Field>
        </div>
        <p className="muted small">
          On the free tier Google Search is only included with Gemini 2.5 Flash-Lite (about 500 searches a day), so research searches with that model and then the main model reads the manuals and writes the port list. If a model's free daily allowance runs out, SignalForge moves on to the next free model by itself. Research runs in the background, two at a time, while this page is open; if you close it, unfinished research starts again next time.
        </p>
      </section>
      <SignalColorsSection />
      <div className="row">
        <span className="grow" />
        <button className="primary" onClick={() => void refreshSettings().then(close)}>
          Done
        </button>
      </div>
    </Modal>
  );
}

/** Line colour for each signal type on the schematic (saved in this browser). */
function SignalColorsSection() {
  useStore((s) => s.colorVersion);
  const { setFamilyColor } = useStore.getState();
  const overrides = familyColorOverrides();
  return (
    <section>
      <h4>Signal line colours</h4>
      <div className="sig-colors">
        {SIGNAL_FAMILIES.map((f) => {
          const fam = f as SignalFamily;
          return (
            <label key={f} className="sig-color">
              <input type="color" value={familyColor(fam)} onChange={(e) => setFamilyColor(fam, e.target.value)} />
              <span>{FAMILY_INFO[fam].name}</span>
              {overrides[fam] && (
                <button className="small link" onClick={(e) => (e.preventDefault(), setFamilyColor(fam, undefined))} title={`Back to the default (${defaultFamilyColor(fam)})`}>
                  reset
                </button>
              )}
            </label>
          );
        })}
      </div>
      <p className="muted small">
        The colour of the lines on the schematic for each kind of signal. A cable's own colour code (set on the cable) is shown on its label and never changes the line.{' '}
        {Object.keys(overrides).length > 0 && (
          <button className="small link" onClick={() => setFamilyColor(undefined)}>
            Reset all to default
          </button>
        )}
      </p>
    </section>
  );
}

// ------------------------------------------------------------------ import list / BOM

export function ImportBomDialog() {
  const project = useStore((s) => s.project)!;
  const { closeDialog, addByQuery, update, toast } = useStore.getState();
  const [text, setText] = useState('');
  const [files, setFiles] = useState<Upload[]>([]);
  const [items, setItems] = useState<(BomItem & { on: boolean })[]>();
  const [questions, setQuestions] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const close = () => closeDialog('importBom');

  async function parse() {
    setBusy(true);
    try {
      const r = await api.parseBom(text, files.map((f) => f.id));
      setItems(r.items.map((i) => ({ ...i, on: true })));
      setQuestions(r.questions);
    } catch (e) {
      toast(`Could not read the list: ${(e as Error).message}`, 'error');
    } finally {
      setBusy(false);
    }
  }

  async function addAll() {
    if (!items) return;
    setBusy(true);
    let devices = 0;
    let cables = 0;
    try {
      for (const it of items.filter((i) => i.on)) {
        let zoneId: string | undefined;
        if (it.zone.trim()) update((p) => void (zoneId = ensureZone(p, it.zone)));
        if (it.kind === 'cable') {
          update((p) => {
            for (let n = 0; n < it.quantity; n++) {
              const t = nowIso();
              const c: Cable = { id: newId('cab'), number: '', kind: 'cable', status: 'spare', cableTypeId: suggestCableType(undefined, it.from_connector || undefined, it.to_connector || undefined), stockEnds: { a: it.from_connector || undefined, b: it.to_connector || undefined }, lengthM: it.length_m || undefined, colorName: it.color || undefined, color: jacketHex(undefined, it.color), manufacturer: it.manufacturer || undefined, model: it.model || undefined, notes: [it.query, it.notes].filter(Boolean).join(' - ') || undefined, createdAt: t, updatedAt: t, from: undefined, to: undefined };
              c.number = nextCableNumber(p, c);
              p.cables[c.id] = c;
              cables++;
            }
          });
        } else {
          const q = [it.manufacturer, it.model].filter(Boolean).join(' ') || it.query;
          await addByQuery({ query: q, quantity: it.quantity, serials: it.serial_numbers, zoneId, notes: it.notes || undefined, category: it.category });
          devices += it.quantity;
        }
      }
      toast(`Added ${devices} devices and ${cables} spare cables. Unknown items are being researched in the background.`, 'ok');
      close();
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title="Import an equipment list / BOM"
      onClose={close}
      wide="xl"
      footer={
        <>
          <span className="grow" />
          {!items ? (
            <button className="primary" disabled={busy || (!text.trim() && !files.length)} onClick={() => void parse()}>
              {busy ? <Loader2 size={14} className="spin" /> : null} Read the list
            </button>
          ) : (
            <>
              <button onClick={() => setItems(undefined)}>Back</button>
              <button className="primary" disabled={busy} onClick={() => void addAll()}>
                {busy ? <Loader2 size={14} className="spin" /> : <Plus size={14} />} Add {items.filter((i) => i.on).length} items to the project
              </button>
            </>
          )}
        </>
      }
    >
      {!items ? (
        <>
          <p className="small">Paste anything: a spreadsheet, a quote, an invoice, a list typed from memory, or a description ("2 Shure SM58s on stage, a Yamaha MG10XU at the desk, 3 x 10m XLR cables…"). You can also attach photos or PDFs of lists and invoices.</p>
          <textarea rows={12} value={text} onChange={(e) => setText(e.target.value)} placeholder={'Allen & Heath ZED-24 mixer S/N Z242X-01001330\n2x Shure SM58\nBehringer DI100 DI box\n4x 10m XLR cable (black)\nHybrid 12" active speaker x2\n…'} />
          <div className="photo-row">
            <label className="btn">
              <UploadIcon size={14} /> Attach photos / PDF
              <input type="file" accept="image/*,application/pdf" multiple hidden onChange={async (e) => e.target.files && setFiles([...files, ...(await uploadFiles(e.target.files))])} />
            </label>
            {files.map((f) => (
              <span key={f.id} className="pill">
                {f.name ?? f.id}
              </span>
            ))}
          </div>
        </>
      ) : (
        <>
          {questions.length > 0 && (
            <div className="callout info small">
              <b>Worth checking:</b>
              <ul>
                {questions.map((q, i) => (
                  <li key={i}>{q}</li>
                ))}
              </ul>
            </div>
          )}
          <div className="grid-wrap">
            <table className="grid">
              <thead>
                <tr>
                  <th />
                  <th>Kind</th>
                  <th>Qty</th>
                  <th>Item</th>
                  <th>Type</th>
                  <th>Serials</th>
                  <th>Zone</th>
                  <th>Cable ends / length / colour</th>
                </tr>
              </thead>
              <tbody>
                {items.map((it, i) => (
                  <tr key={i}>
                    <td>
                      <input type="checkbox" checked={it.on} onChange={(e) => setItems(items.map((x, j) => (j === i ? { ...x, on: e.target.checked } : x)))} />
                    </td>
                    <td>{it.kind}</td>
                    <td>
                      <input className="w40" type="number" value={it.quantity} onChange={(e) => setItems(items.map((x, j) => (j === i ? { ...x, quantity: Math.max(1, parseInt(e.target.value) || 1) } : x)))} />
                    </td>
                    <td>
                      <input value={[it.manufacturer, it.model].filter(Boolean).join(' ') || it.query} onChange={(e) => setItems(items.map((x, j) => (j === i ? { ...x, manufacturer: '', model: e.target.value, query: e.target.value } : x)))} />
                    </td>
                    <td className="small">{it.kind === 'device' ? getCategory(it.category).name : ''}</td>
                    <td className="small">{it.serial_numbers.join(', ')}</td>
                    <td>
                      <input className="w80" value={it.zone} onChange={(e) => setItems(items.map((x, j) => (j === i ? { ...x, zone: e.target.value } : x)))} />
                    </td>
                    <td className="small">{it.kind === 'cable' ? `${connectorName(it.from_connector)} → ${connectorName(it.to_connector)}${it.length_m ? `, ${it.length_m} m` : ''}${it.color ? `, ${it.color}` : ''}` : ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="muted small">
            Devices you already have in a library are added instantly; everything else is researched in the background. Loose cables are added to the cable inventory as spares - connect them later. Project: {project.name}
          </p>
        </>
      )}
    </Modal>
  );
}

// ------------------------------------------------------------------ identify plug / connector from photo

export function PhotoIdentifyDialog() {
  const dlg = useStore((s) => s.dialogs.photoId)!;
  const project = useStore((s) => s.project)!;
  const { closeDialog, update, toast } = useStore.getState();
  const [photos, setPhotos] = useState<Upload[]>([]);
  const [res, setRes] = useState<ConnectorIdentification>();
  const [busy, setBusy] = useState(false);
  const cable = dlg.cableId ? project.cables[dlg.cableId] : undefined;
  const close = () => closeDialog('photoId');

  async function onFiles(files: FileList | null) {
    if (!files?.length) return;
    setBusy(true);
    try {
      const ups = await uploadFiles(files);
      setPhotos(ups);
      setRes(await api.identifyConnector(ups.map((u) => u.id), cable ? `This is cable ${cable.number}` : undefined));
    } catch (e) {
      toast(`Identification failed: ${(e as Error).message}`, 'error');
    } finally {
      setBusy(false);
    }
  }

  function apply() {
    if (!cable || !res) return;
    update((p) => {
      const c = p.cables[cable.id];
      if (res.cable.end_a && c.from) c.from = { ...c.from, connector: res.cable.end_a };
      if (res.cable.end_b && c.to) c.to = { ...c.to, connector: res.cable.end_b };
      if (!res.cable.end_b && res.cable.end_a && !res.is_cable && c.from) c.from = { ...c.from, connector: res.items[0]?.connector ?? c.from.connector };
      if (res.cable.cable_type && res.cable.cable_type !== 'unknown') c.cableTypeId = res.cable.cable_type;
      if (res.cable.color) {
        c.colorName = res.cable.color;
        c.color = jacketHex(undefined, res.cable.color);
      }
      if (res.cable.estimated_length_m > 0 && !c.lengthM) c.lengthM = res.cable.estimated_length_m;
      c.updatedAt = nowIso();
    });
    toast(`Updated cable ${cable.number}`, 'ok');
    close();
  }

  return (
    <Modal
      title="Identify plugs & connectors from a photo"
      onClose={close}
      wide
      footer={
        <>
          <span className="grow" />
          {cable && res && (
            <button className="primary" onClick={apply}>
              Apply to cable {cable.number}
            </button>
          )}
        </>
      }
    >
      <p className="small">Take a clear, close photo of the plug end(s) - pins visible if possible. Works for SANS 164 (large/small round pin), Europlug, IEC C5/C7/C13/C15/C19, DC barrels (5.5×2.1, 5.5×2.5, 4.0×1.7, 3.5×1.35, EIAJ), and all audio/video/data connectors.</p>
      <label className="btn">
        {busy ? <Loader2 size={14} className="spin" /> : <FileUp size={14} />} Choose photo(s)
        <input type="file" accept="image/*" capture="environment" multiple hidden onChange={(e) => void onFiles(e.target.files)} />
      </label>
      <div className="photo-row">
        {photos.map((p) => (
          <UploadImg key={p.id} url={p.url} className="thumb big" alt="" />
        ))}
      </div>
      {res && (
        <>
          <ul className="ident-list">
            {res.items.map((it, i) => (
              <li key={i}>
                <b>{connectorName(it.connector)}</b> <span className={`pill conf-${it.confidence}`}>{it.confidence}</span>
                <div className="small">{it.what_i_see}</div>
                {it.alternatives.length > 0 && <div className="muted small">Could also be: {it.alternatives.map(connectorName).join(', ')}</div>}
                {it.safety_note && <div className="err small">⚠ {it.safety_note}</div>}
              </li>
            ))}
          </ul>
          {res.is_cable && (
            <p className="small">
              Cable: {connectorName(res.cable.end_a)} → {connectorName(res.cable.end_b)} · {res.cable.cable_type} · {res.cable.color}
              {res.cable.estimated_length_m ? ` · ~${res.cable.estimated_length_m} m` : ''}
            </p>
          )}
          {res.notes && <p className="muted small">{res.notes}</p>}
        </>
      )}
    </Modal>
  );
}

// ------------------------------------------------------------------ projects

export function ProjectsDialog() {
  const list = useStore((s) => s.projectList);
  const current = useStore((s) => s.project);
  const cloud = useStore((s) => s.cloud);
  const { closeDialog, openProject, newProject, importProject, loadProjectList, refreshLibrary, toast, openDialog } = useStore.getState();
  const [name, setName] = useState('');
  const [venue, setVenue] = useState('');
  const [backups, setBackups] = useState<string[]>([]);
  const [trash, setTrash] = useState<Omit<TrashRow, 'data'>[]>([]);
  const [busy, setBusy] = useState('');
  const close = () => closeDialog('projects');
  const loadTrash = () => void api.trash().then(setTrash).catch(() => setTrash([]));
  useEffect(() => {
    void loadProjectList();
    loadTrash();
    if (current) void api.backups(current.id).then(setBackups).catch(() => setBackups([]));
  }, [current, loadProjectList]);
  const run = async (label: string, fn: () => Promise<void>) => {
    setBusy(label);
    try {
      await fn();
    } catch (err) {
      toast(`${label} failed: ${(err as Error).message}`, 'error');
    } finally {
      setBusy('');
    }
  };
  const readJsonFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    return f ? JSON.parse(await f.text()) : undefined;
  };
  return (
    <Modal title="Projects" onClose={close} wide>
      <section>
        <h4>Open</h4>
        <div className="proj-list">
          {list.map((p) => (
            <div key={p.id} className={`proj${p.id === current?.id ? ' on' : ''}`}>
              <button className="link grow" onClick={() => void openProject(p.id).then(close)}>
                <FolderOpen size={14} /> <b>{p.name}</b> {p.venue ? `- ${p.venue}` : ''}
                <span className="muted small">
                  {' '}
                  {p.devices} devices · {p.cables} cables · {p.updatedAt?.slice(0, 16).replace('T', ' ')}
                </span>
                {cloud.user && <CloudBadge id={p.id} />}
              </button>
              {cloud.user && (
                <button className="icon" title="Share with your team" onClick={() => openDialog('share', p.id)}>
                  <Users size={14} />
                </button>
              )}
              {p.id !== current?.id && (
                <button
                  className="icon"
                  title="Delete (kept in Recently deleted for 30 days)"
                  onClick={async () => {
                    const info = cloud.user ? cloud.projects[p.id] : undefined;
                    const mine = !info || info.members.some((m) => m.userId === cloud.user?.id && m.role === 'owner');
                    const others = (info?.members.length ?? 1) - 1;
                    const question = !mine
                      ? `Leave "${p.name}"? It is removed from your computers (a copy stays in Recently deleted for 30 days). The rest of the team keeps it; you can rejoin with a new invite link.`
                      : others > 0
                        ? `Delete "${p.name}" for everyone? ${others} other ${others === 1 ? 'person' : 'people'} on the team will lose it too. You can restore it from "Recently deleted" for 30 days.`
                        : `Delete "${p.name}"? You can restore it from "Recently deleted" for 30 days.`;
                    if (!confirm(question)) return;
                    await api.deleteProject(p.id);
                    void loadProjectList();
                    loadTrash();
                  }}
                >
                  <Trash2 size={14} />
                </button>
              )}
            </div>
          ))}
        </div>
      </section>
      <section>
        <h4>New project</h4>
        <div className="row">
          <input className="grow" placeholder="Project name (e.g. Main sanctuary AV)" value={name} onChange={(e) => setName(e.target.value)} />
          <input placeholder="Venue" value={venue} onChange={(e) => setVenue(e.target.value)} />
          <button className="primary" disabled={!name.trim()} onClick={() => void newProject(name.trim(), venue.trim()).then(close)}>
            <Plus size={14} /> Create
          </button>
        </div>
      </section>
      <section>
        <h4>Move to another computer / back up</h4>
        <p className="small">
          {cloud.user
            ? <>Your projects are synced to the cloud, so they are on every computer where you sign in. Files are still handy for sending a copy to someone, or for a backup of your own.</>
            : <>Your projects are saved in <b>this browser on this computer</b>.{cloud.configured ? <> <b>Sign in</b> (top right) to sync them between computers automatically, or</> : ' To carry on somewhere else,'} export the project (photos included) and import it in SignalForge there, or back up everything and restore it. Clearing this browser's site data deletes your projects, so download a backup now and then.</>}
        </p>
        <div className="row wrap">
          {current && (
            <button
              disabled={!!busy}
              onClick={() =>
                void run('Export', async () => downloadText(JSON.stringify(await api.projectFile(current)), `${safeName(current.name)}.signalforge.json`, 'application/json'))
              }
            >
              <Download size={14} /> Export this project
            </button>
          )}
          <label className={`btn${busy ? ' disabled' : ''}`}>
            <UploadIcon size={14} /> Import a project file
            <input
              type="file"
              accept="application/json,.json"
              hidden
              disabled={!!busy}
              onChange={(e) =>
                void run('Import', async () => {
                  const raw = await readJsonFile(e);
                  if (!raw) return;
                  if ((raw as { format?: string }).format === 'signalforge-backup') throw new Error('That is a full backup - use "Restore a backup" instead.');
                  await importProject(raw);
                  close();
                })
              }
            />
          </label>
          <span className="grow" />
          <button
            disabled={!!busy}
            onClick={() =>
              void run('Backup', async () => downloadText(JSON.stringify(await api.backupFile()), `signalforge-backup-${new Date().toISOString().slice(0, 10)}.json`, 'application/json'))
            }
          >
            {busy === 'Backup' ? <Loader2 size={14} className="spin" /> : <Download size={14} />} Back up everything
          </button>
          <label className={`btn${busy ? ' disabled' : ''}`}>
            <UploadIcon size={14} /> Restore a backup
            <input
              type="file"
              accept="application/json,.json"
              hidden
              disabled={!!busy}
              onChange={(e) =>
                void run('Restore', async () => {
                  const raw = await readJsonFile(e);
                  if (!raw) return;
                  const r = await api.restoreBackupFile(raw);
                  await Promise.all([loadProjectList(), refreshLibrary()]);
                  toast(`Restored ${r.projects} project(s) and ${r.models} library model(s). Newer copies already here were kept.`, 'ok');
                })
              }
            />
          </label>
        </div>
      </section>
      {current && backups.length > 0 && (
        <section>
          <h4>Automatic backups of "{current.name}"</h4>
          <div className="proj-list small">
            {backups.slice(0, 12).map((b) => (
              <div key={b} className="proj">
                <span className="grow">{b.replace('.json', '').replace(/T(\d\d)-(\d\d)-(\d\d)-\d+Z/, ' $1:$2:$3 UTC')}</span>
                <button
                  className="small"
                  onClick={async () => {
                    const p = await api.backup(current.id, b);
                    p.name = `${p.name} (restored ${b.slice(0, 10)})`;
                    p.id = newId('prj');
                    await importProject(p);
                    close();
                  }}
                >
                  Restore as copy
                </button>
              </div>
            ))}
          </div>
        </section>
      )}
      {trash.length > 0 && (
        <section>
          <h4>Recently deleted (kept 30 days)</h4>
          <div className="proj-list small">
            {trash.slice(0, 20).map((t) => (
              <div key={t.key} className="proj">
                <span className="grow">
                  {t.kind === 'project' ? 'Project' : 'Library model'}: <b>{t.name}</b> <span className="muted">· deleted {t.deletedAt.slice(0, 16).replace('T', ' ')}</span>
                </span>
                <button
                  className="small"
                  onClick={async () => {
                    await api.restoreTrash(t.key);
                    await Promise.all([loadProjectList(), refreshLibrary()]);
                    loadTrash();
                    toast(`Restored "${t.name}"`, 'ok');
                  }}
                >
                  Restore
                </button>
              </div>
            ))}
          </div>
        </section>
      )}
    </Modal>
  );
}

/** Whether a project is in the cloud, and with how many people. */
function CloudBadge({ id }: { id: string }) {
  const info = useStore((s) => s.cloud.projects[id]);
  if (!info) return <span className="pill" title="Not in the cloud yet (empty projects are uploaded once something is added)">this browser only</span>;
  const n = info.members.length;
  return <span className="pill" title={info.members.map((m) => m.name ?? m.email).join(', ')}>{n > 1 ? `shared · ${n} people` : 'synced'}</span>;
}
