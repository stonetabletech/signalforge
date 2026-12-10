import { useMemo, useState } from 'react';
import { bomReport, cableInventory, inventoryReport, sortedDevices, type BomGrouping } from '@signalforge/core';
import { useStore } from '../store';
import { ExportMenu, ReportGrid } from '../components/ui';

type Tab = 'bom' | 'devices' | 'cables';

export function InventoryView() {
  const project = useStore((s) => s.project)!;
  const { focusDevices } = useStore.getState();
  const [tab, setTab] = useState<Tab>('bom');
  const [grouping, setGrouping] = useState<BomGrouping>('model');
  const table = useMemo(() => (tab === 'bom' ? bomReport(project, grouping) : tab === 'devices' ? inventoryReport(project) : cableInventory(project)), [project, tab, grouping]);
  const devices = useMemo(() => sortedDevices(project), [project]);
  const pending = Object.values(project.models).filter((m) => m.research?.status === 'pending').length;

  return (
    <div className="page">
      <div className="page-head">
        <h2>Inventory & BOM</h2>
        <div className="seg small">
          <button className={tab === 'bom' ? 'on' : ''} onClick={() => setTab('bom')}>
            Bill of materials
          </button>
          <button className={tab === 'devices' ? 'on' : ''} onClick={() => setTab('devices')}>
            Every item (serials)
          </button>
          <button className={tab === 'cables' ? 'on' : ''} onClick={() => setTab('cables')}>
            Cables & leads
          </button>
        </div>
        {tab === 'bom' && (
          <select value={grouping} onChange={(e) => setGrouping(e.target.value as BomGrouping)}>
            <option value="model">Group: by model</option>
            <option value="zone">Group: by zone</option>
            <option value="rack">Group: by rack</option>
            <option value="category">Group: by type</option>
          </select>
        )}
        <span className="grow" />
        <ExportMenu tables={() => [table]} />
      </div>
      {pending > 0 && <p className="callout info small">{pending} item(s) are still being researched - their details fill in automatically.</p>}
      <ReportGrid
        table={table}
        onRowClick={
          tab === 'devices'
            ? (r) => {
                const d = devices.find((x) => x.tag === r.tag);
                if (d) focusDevices([d.id]);
              }
            : undefined
        }
      />
      <p className="muted small">This inventory is always current: it is computed live from the drawing, so every device, adapter, dongle, DI box, hub and multiplug you add appears here automatically. Use "Copy for Google Sheets" then paste into a sheet, or export Excel/Word and open it in Google Drive.</p>
    </div>
  );
}
