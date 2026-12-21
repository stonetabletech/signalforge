/**
 * Pick the connector on one end of a cable or adapter: a gender, then a type from a
 * searchable list (by category). The search understands "quarter inch", 1/4", 6.35mm,
 * 6.5mm... as the same jack, and forgives small typos.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, Search } from 'lucide-react';
import {
  CONNECTOR_CATEGORIES, GENDER_NAMES, connectorCategoryName, familyConnector, familyOfConnector, genderInQuery, getConnector, searchConnectorFamilies, variantLabel,
  type ConnectorCategoryId, type ConnectorFamily, type Gender,
} from '@signalforge/core';

const ALL_GENDERS: Gender[] = ['male', 'female', 'neutral'];
const COMMONNESS = ['', 'Everyday', 'Common', 'Specialist'];

export interface ConnectorEndPickerProps {
  value?: string;
  onChange: (connectorId: string | undefined) => void;
  /** Category the list opens on when nothing is chosen yet. */
  defaultCategory?: ConnectorCategoryId | 'all';
  /** Stack gender above type (narrow spaces). */
  stacked?: boolean;
  labels?: boolean;
  disabled?: boolean;
}

/** Gender + type selectors for one end. */
export function ConnectorEndPicker({ value, onChange, defaultCategory, stacked, labels = true, disabled }: ConnectorEndPickerProps) {
  const fv = familyOfConnector(value);
  const [pendingGender, setPendingGender] = useState<Gender | undefined>();
  const gender = fv?.variant.gender ?? pendingGender;
  const family = fv?.family;
  const unknownConnector = value && !fv ? getConnector(value)?.name ?? value : undefined;
  const genders = family ? family.variants : ALL_GENDERS.map((g) => ({ gender: g, connector: '', label: undefined }));

  const setGender = (g: Gender | undefined) => {
    if (family) onChange(familyConnector(family.id, g));
    else setPendingGender(g);
  };
  const setFamily = (f: ConnectorFamily, hint?: Gender) => {
    const want = hint ?? gender;
    const v = f.variants.find((x) => x.gender === want) ?? f.variants[0];
    setPendingGender(undefined);
    onChange(v?.connector);
  };

  return (
    <div className={`end-picker${stacked ? ' stacked' : ''}`}>
      <label className="ep-field">
        {labels && <span className="ep-label">Connector gender</span>}
        <select value={gender ?? ''} disabled={disabled || (family && family.variants.length < 2)} onChange={(e) => setGender((e.target.value || undefined) as Gender | undefined)} title={family ? undefined : 'Male = plug with pins, Female = socket'}>
          {!gender && <option value="">Choose…</option>}
          {genders.map((v) => (
            <option key={v.gender} value={v.gender}>
              {family ? variantLabel(v) : GENDER_NAMES[v.gender]}
            </option>
          ))}
        </select>
      </label>
      <label className="ep-field grow">
        {labels && <span className="ep-label">Connector type</span>}
        <FamilyPicker family={family} fallbackText={unknownConnector} defaultCategory={family?.category ?? defaultCategory} onPick={setFamily} disabled={disabled} />
      </label>
    </div>
  );
}

/** The "Connector type" button and its searchable drop-down list. */
export function FamilyPicker({ family, fallbackText, defaultCategory = 'all', onPick, disabled }: { family?: ConnectorFamily; fallbackText?: string; defaultCategory?: ConnectorCategoryId | 'all'; onPick: (f: ConnectorFamily, genderHint?: Gender) => void; disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button ref={btn} type="button" className="fam-btn" disabled={disabled} onClick={() => setOpen((o) => !o)} title={family ? `${family.name}\n${family.signals}` : undefined} aria-haspopup="listbox" aria-expanded={open}>
        <span className="fam-btn-text">{family?.name ?? fallbackText ?? 'Choose…'}</span>
        <ChevronDown size={14} />
      </button>
      {open && <FamilyList anchor={btn.current} current={family} defaultCategory={family?.category ?? defaultCategory} onClose={() => setOpen(false)} onPick={(f, g) => (onPick(f, g), setOpen(false))} />}
    </>
  );
}

function FamilyList({ anchor, current, defaultCategory, onPick, onClose }: { anchor: HTMLElement | null; current?: ConnectorFamily; defaultCategory: ConnectorCategoryId | 'all'; onPick: (f: ConnectorFamily, genderHint?: Gender) => void; onClose: () => void }) {
  const [q, setQ] = useState('');
  const [cat, setCat] = useState<ConnectorCategoryId | 'all'>(defaultCategory);
  const [active, setActive] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number; width: number; maxHeight: number; above: boolean }>();

  // Searching looks through every category (the chosen one first), so typing "hdmi" while on Audio still finds it.
  const searching = !!q.trim();
  const shown = useMemo(() => {
    if (!searching) {
      const all = searchConnectorFamilies('', { category: cat });
      if (cat !== 'all') return all;
      const order = CONNECTOR_CATEGORIES.map((c) => c.id as string);
      return [...all].sort((x, y) => order.indexOf(x.family.category) - order.indexOf(y.family.category) || y.score - x.score || x.family.name.localeCompare(y.family.name));
    }
    const all = searchConnectorFamilies(q);
    return cat === 'all' ? all : [...all.filter((r) => r.family.category === cat), ...all.filter((r) => r.family.category !== cat)];
  }, [q, cat, searching]);
  useEffect(() => setActive(0), [q, cat]);

  useLayoutEffect(() => {
    if (!anchor) return;
    const place = () => {
      const r = anchor.getBoundingClientRect();
      const width = Math.max(340, r.width);
      const left = Math.min(r.left, window.innerWidth - width - 8);
      const below = window.innerHeight - r.bottom - 12;
      const above = r.top - 12;
      const up = below < 280 && above > below;
      setPos({ left: Math.max(8, left), top: up ? r.top - 6 : r.bottom + 6, width, maxHeight: Math.min(460, up ? above : below), above: up });
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [anchor]);

  useEffect(() => {
    const down = (e: MouseEvent) => {
      if (box.current?.contains(e.target as Node) || anchor?.contains(e.target as Node)) return;
      onClose();
    };
    window.addEventListener('mousedown', down, true);
    return () => window.removeEventListener('mousedown', down, true);
  }, [anchor, onClose]);

  useEffect(() => {
    list.current?.querySelector<HTMLElement>(`[data-i="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  if (!pos) return null;
  const pick = (f: ConnectorFamily) => onPick(f, genderInQuery(q));
  let lastCat = '';
  return createPortal(
    <div
      ref={box}
      className="fam-pop"
      style={{ left: pos.left, top: pos.top, width: pos.width, maxHeight: pos.maxHeight, transform: pos.above ? 'translateY(-100%)' : undefined }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') { e.stopPropagation(); onClose(); }
        if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(shown.length - 1, a + 1)); }
        if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(0, a - 1)); }
        if (e.key === 'Enter' && shown[active]) { e.preventDefault(); pick(shown[active].family); }
      }}
    >
      <div className="fam-pop-head">
        <span className="fam-search">
          <Search size={14} />
          <input autoFocus placeholder='Search… e.g. XLR, quarter inch, 6.35mm, kettle' value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search connector types" />
        </span>
        <select value={cat} onChange={(e) => setCat(e.target.value as ConnectorCategoryId | 'all')} aria-label="Connector category">
          <option value="all">All categories</option>
          {CONNECTOR_CATEGORIES.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </div>
      <ul ref={list} className="fam-list" role="listbox">
        {shown.map((r, i) => {
          const f = r.family;
          const head = !searching && cat === 'all' && f.category !== lastCat ? connectorCategoryName(f.category) : undefined;
          lastCat = f.category;
          return [
            head ? (
              <li key={`h-${f.category}`} className="fam-cat" aria-hidden>
                {head}
              </li>
            ) : null,
            <li
              key={f.id}
              data-i={i}
              role="option"
              aria-selected={current?.id === f.id}
              className={`fam-item${i === active ? ' active' : ''}${current?.id === f.id ? ' current' : ''}`}
              onMouseEnter={() => setActive(i)}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pick(f)}
              title={`${f.name}\nCarries: ${f.signals || '-'}\n${COMMONNESS[f.commonness] ?? ''}${f.thunderbolt5 ? ' · could be replaced by a Thunderbolt 5 / USB-C link' : ''}`}
            >
              <span className="fam-name">
                {f.name}
                <span className={`fam-common c${f.commonness}`} title={COMMONNESS[f.commonness]} />
                {searching && <span className="fam-tag">{connectorCategoryName(f.category)}</span>}
              </span>
              {f.signals && <span className="fam-sig">{f.signals}</span>}
            </li>,
          ];
        })}
        {!shown.length && <li className="fam-empty">No connector matches “{q}”. Try fewer letters, or another word for it.</li>}
      </ul>
    </div>,
    document.body,
  );
}
