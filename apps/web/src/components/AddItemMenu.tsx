/** "+ Add item": a device, a cable or an adapter. */
import { useEffect, useRef, useState } from 'react';
import { Cable, ChevronDown, Plug, Plus, Speaker } from 'lucide-react';
import { useStore } from '../store';

export function AddItemMenu() {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const { openDialog } = useStore.getState();
  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('mousedown', down);
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('mousedown', down);
      window.removeEventListener('keydown', key);
    };
  }, [open]);
  const choose = (fn: () => void) => () => {
    setOpen(false);
    fn();
  };
  return (
    <div className="menu-wrap" ref={box}>
      <button className="primary" onClick={() => setOpen((o) => !o)} aria-haspopup="menu" aria-expanded={open}>
        <Plus size={15} /> Add item <ChevronDown size={14} />
      </button>
      {open && (
        <div className="menu" role="menu">
          <button role="menuitem" onClick={choose(() => openDialog('addDevice', true))}>
            <Speaker size={16} />
            <span>
              <b>Add device</b>
              <small>Mixer, mic, speaker, PC, multiplug… (researched by AI if new)</small>
            </span>
          </button>
          <button role="menuitem" onClick={choose(() => openDialog('cableBuilder', { kind: 'cable' }))}>
            <Cable size={16} />
            <span>
              <b>Add cable</b>
              <small>Choose the connector on each end, length and colour code</small>
            </span>
          </button>
          <button role="menuitem" onClick={choose(() => openDialog('cableBuilder', { kind: 'adapter' }))}>
            <Plug size={16} />
            <span>
              <b>Add adapter</b>
              <small>A passive adapter or gender changer, e.g. XLR female to 1/4" male</small>
            </span>
          </button>
        </div>
      )}
    </div>
  );
}
