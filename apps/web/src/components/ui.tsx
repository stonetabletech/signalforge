import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Download, X } from 'lucide-react';
import {
  CABLE_TYPES, CATEGORIES, CONNECTORS, CONNECTOR_GROUP_NAMES, FAMILY_INFO, SIGNAL_TYPES, type Project, type ReportTable, type SignalFamily,
} from '@signalforge/core';
import { exportTables, FORMAT_LABELS, type ExportFormat } from '../lib/export';
import { useStore } from '../store';

export function Modal({ title, onClose, children, wide, footer }: { title: ReactNode; onClose: () => void; children: ReactNode; wide?: boolean | 'xl'; footer?: ReactNode }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal${wide === 'xl' ? ' xl' : wide ? ' wide' : ''}`} role="dialog" aria-modal="true">
        <div className="modal-head">
          <h2>{title}</h2>
          <button className="icon" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  );
}

export function Field({ label, children, hint, wide }: { label: ReactNode; children: ReactNode; hint?: ReactNode; wide?: boolean }) {
  return (
    <label className={`field${wide ? ' wide' : ''}`}>
      <span className="field-label">{label}</span>
      {children}
      {hint && <span className="field-hint">{hint}</span>}
    </label>
  );
}

/** Text input that commits on blur/Enter (keeps undo history tidy). */
export function TextInput({ value, onCommit, placeholder, type = 'text', className, list }: { value: string | number | undefined; onCommit: (v: string) => void; placeholder?: string; type?: string; className?: string; list?: string }) {
  const [v, setV] = useState(value == null ? '' : String(value));
  useEffect(() => setV(value == null ? '' : String(value)), [value]);
  return (
    <input
      className={className}
      type={type}
      value={v}
      list={list}
      placeholder={placeholder}
      onChange={(e) => setV(e.target.value)}
      onBlur={() => v !== (value == null ? '' : String(value)) && onCommit(v)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
        if (e.key === 'Escape') setV(value == null ? '' : String(value));
      }}
    />
  );
}

export const num = (s: string) => {
  const n = parseFloat(s.replace(',', '.'));
  return Number.isFinite(n) ? n : undefined;
};

const connectorGroups = (() => {
  const m = new Map<string, typeof CONNECTORS>();
  for (const c of CONNECTORS) m.set(c.group, [...(m.get(c.group) ?? []), c]);
  return [...m.entries()];
})();

export function ConnectorSelect({ value, onChange, allowEmpty, className }: { value?: string; onChange: (v: string) => void; allowEmpty?: boolean; className?: string }) {
  return (
    <select className={className} value={value ?? ''} onChange={(e) => onChange(e.target.value)}>
      {(allowEmpty || !value) && <option value="">{allowEmpty ? '(not set)' : 'Choose…'}</option>}
      {connectorGroups.map(([g, list]) => (
        <optgroup key={g} label={CONNECTOR_GROUP_NAMES[g as keyof typeof CONNECTOR_GROUP_NAMES] ?? g}>
          {list.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </optgroup>
      ))}
    </select>
  );
}

const signalGroups = (() => {
  const m = new Map<SignalFamily, typeof SIGNAL_TYPES>();
  for (const s of SIGNAL_TYPES) m.set(s.family, [...(m.get(s.family) ?? []), s]);
  return [...m.entries()];
})();

export function SignalSelect({ value, onChange, className }: { value?: string; onChange: (v: string) => void; className?: string }) {
  return (
    <select className={className} value={value ?? ''} onChange={(e) => onChange(e.target.value)}>
      {!value && <option value="">Choose…</option>}
      {signalGroups.map(([f, list]) => (
        <optgroup key={f} label={FAMILY_INFO[f].name}>
          {list.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </optgroup>
      ))}
    </select>
  );
}

const categoryGroups = (() => {
  const m = new Map<string, typeof CATEGORIES>();
  for (const c of CATEGORIES) m.set(c.group, [...(m.get(c.group) ?? []), c]);
  return [...m.entries()];
})();

export function CategorySelect({ value, onChange }: { value?: string; onChange: (v: string) => void }) {
  return (
    <select value={value ?? ''} onChange={(e) => onChange(e.target.value)}>
      {categoryGroups.map(([g, list]) => (
        <optgroup key={g} label={g}>
          {list.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </optgroup>
      ))}
    </select>
  );
}

export function CableTypeSelect({ value, onChange }: { value?: string; onChange: (v: string) => void }) {
  return (
    <select value={value ?? ''} onChange={(e) => onChange(e.target.value)}>
      <option value="">(not set)</option>
      {CABLE_TYPES.map((c) => (
        <option key={c.id} value={c.id}>
          {c.name}
        </option>
      ))}
    </select>
  );
}

/** Export buttons for one or more report tables. */
export function ExportMenu({ tables, name, formats = ['xlsx', 'pdf', 'docx', 'csv', 'tsv'] }: { tables: () => ReportTable[]; name?: string; formats?: ExportFormat[] }) {
  const project = useStore((s) => s.project) as Project;
  const toast = useStore((s) => s.toast);
  const [busy, setBusy] = useState<string>();
  return (
    <span className="export-menu">
      <Download size={14} className="muted" />
      {formats.map((f) => (
        <button
          key={f}
          className="small"
          disabled={!!busy}
          title={f === 'tsv' ? 'Copies the table; paste into Google Sheets. (For Google Docs, export Word and open it in Docs.)' : undefined}
          onClick={async () => {
            setBusy(f);
            try {
              const msg = await exportTables(project, tables(), f, name);
              if (msg) toast(msg, 'ok');
            } catch (e) {
              toast(`Export failed: ${(e as Error).message}`, 'error');
            } finally {
              setBusy(undefined);
            }
          }}
        >
          {busy === f ? '…' : FORMAT_LABELS[f]}
        </button>
      ))}
    </span>
  );
}

/** Plain table renderer for ReportTable. */
export function ReportGrid({ table, onRowClick, maxRows = 2000 }: { table: ReportTable; onRowClick?: (row: Record<string, unknown>, index: number) => void; maxRows?: number }) {
  const rows = useMemo(() => table.rows.slice(0, maxRows), [table, maxRows]);
  let lastGroup: unknown = Symbol();
  return (
    <div className="grid-wrap">
      <table className="grid">
        <thead>
          <tr>
            {table.columns.map((c) => (
              <th key={c.key} style={{ textAlign: c.align ?? 'left' }}>
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => {
            const group = table.groupBy ? r[table.groupBy] : undefined;
            const showGroup = table.groupBy && group !== lastGroup;
            lastGroup = group;
            return [
              showGroup ? (
                <tr key={`g${i}`} className="group-row">
                  <td colSpan={table.columns.length}>{String(group ?? '')}</td>
                </tr>
              ) : null,
              <tr key={i} onClick={onRowClick ? () => onRowClick(r, i) : undefined} className={onRowClick ? 'clickable' : undefined}>
                {table.columns.map((c) => (
                  <td key={c.key} style={{ textAlign: c.align ?? 'left' }}>
                    {r[c.key] == null ? '' : String(r[c.key])}
                  </td>
                ))}
              </tr>,
            ];
          })}
          {!rows.length && (
            <tr>
              <td colSpan={table.columns.length} className="muted center">
                Nothing yet.
              </td>
            </tr>
          )}
        </tbody>
        {table.footer && (
          <tfoot>
            <tr>
              {table.columns.map((c) => (
                <td key={c.key} style={{ textAlign: c.align ?? 'left' }}>
                  {table.footer![c.key] == null ? '' : String(table.footer![c.key])}
                </td>
              ))}
            </tr>
          </tfoot>
        )}
      </table>
      {table.rows.length > maxRows && <p className="muted">Showing {maxRows} of {table.rows.length} rows - export to see everything.</p>}
    </div>
  );
}
