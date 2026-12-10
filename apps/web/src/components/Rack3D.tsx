/** 3D rack elevation (three.js): every racked device as a box at its real U position and depth. */
import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { getDevicePorts, signalFamily } from '@signalforge/core';
import { useStore } from '../store';
import { familyColor } from '../lib/colors';
import { Modal } from './ui';
import { rackUnits } from '../views/RacksView';

const U = 44.45; // mm
const RACK_W = 482.6; // 19"
const INNER_W = 450;

function labelTexture(lines: string[], w: number, h: number, ports: { x: number; y: number; color: string }[]) {
  const c = document.createElement('canvas');
  const scale = 2;
  c.width = Math.max(64, Math.round(w * scale));
  c.height = Math.max(32, Math.round(h * scale));
  const g = c.getContext('2d')!;
  g.fillStyle = '#1f2937';
  g.fillRect(0, 0, c.width, c.height);
  for (const p of ports) {
    g.fillStyle = p.color;
    g.beginPath();
    g.arc(p.x * c.width, p.y * c.height, Math.max(3, c.height * 0.06), 0, Math.PI * 2);
    g.fill();
  }
  g.fillStyle = '#f8fafc';
  g.font = `bold ${Math.min(36, c.height * 0.32)}px sans-serif`;
  g.fillText(lines[0], 14, Math.min(40, c.height * 0.4));
  g.font = `${Math.min(26, c.height * 0.24)}px sans-serif`;
  g.fillStyle = '#cbd5e1';
  if (lines[1]) g.fillText(lines[1], 14, Math.min(72, c.height * 0.75));
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function Rack3D() {
  const rackId = useStore((s) => s.dialogs.rack3d)!;
  const project = useStore((s) => s.project)!;
  const { closeDialog } = useStore.getState();
  const host = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<'front' | 'rear'>('front');
  const camRef = useRef<{ cam: THREE.PerspectiveCamera; controls: OrbitControls; h: number; depth: number }>();
  const rack = project.racks[rackId];

  useEffect(() => {
    const el = host.current;
    if (!el || !rack) return;
    const width = el.clientWidth;
    const height = el.clientHeight;
    const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    renderer.setPixelRatio(window.devicePixelRatio);
    renderer.setSize(width, height);
    el.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#0b1220');
    const H = rack.units * U;
    const D = rack.depthMm ?? 600;
    const cam = new THREE.PerspectiveCamera(40, width / height, 1, 20000);
    cam.position.set(700, H * 0.7, D / 2 + Math.max(900, H * 1.5));
    const controls = new OrbitControls(cam, renderer.domElement);
    controls.target.set(0, H / 2, 0);
    controls.update();
    camRef.current = { cam, controls, h: H, depth: D };

    scene.add(new THREE.AmbientLight(0xffffff, 1.4));
    const dl = new THREE.DirectionalLight(0xffffff, 1.1);
    dl.position.set(800, 2000, 1500);
    scene.add(dl);

    // Frame: 4 posts + top/bottom
    const frameMat = new THREE.MeshStandardMaterial({ color: '#334155', metalness: 0.4, roughness: 0.6 });
    for (const x of [-RACK_W / 2, RACK_W / 2])
      for (const z of [-D / 2, D / 2]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(16, H + 40, 16), frameMat);
        post.position.set(x, H / 2, z);
        scene.add(post);
      }
    for (const y of [-10, H + 10]) {
      const plate = new THREE.Mesh(new THREE.BoxGeometry(RACK_W + 16, 12, D + 16), frameMat);
      plate.position.set(0, y, 0);
      scene.add(plate);
    }
    const grid = new THREE.GridHelper(3000, 30, 0x1e293b, 0x1e293b);
    grid.position.y = -16;
    scene.add(grid);

    // Devices
    for (const d of Object.values(project.devices)) {
      if (d.rack?.rackId !== rack.id) continue;
      const m = project.models[d.modelId];
      const units = rackUnits(project, d);
      const half = !!m?.rack?.halfWidth;
      const w = half ? INNER_W / 2 - 4 : INNER_W;
      const h = units * U - 3;
      const depth = Math.min(D - 20, m?.dimensions?.depthMm ?? 300);
      const zFront = d.rack.face === 'front' ? D / 2 - depth / 2 : -D / 2 + depth / 2;
      const ports = getDevicePorts(project, d);
      const tex = (f: 'front' | 'rear') =>
        labelTexture([`${d.tag}`, `${m?.manufacturer ?? ''} ${m?.model ?? ''}`.trim()], w, h, ports.filter((p) => (p.layout?.face ?? 'rear') === f).map((p) => ({ x: p.layout?.x ?? 0.5, y: p.layout?.y ?? 0.5, color: familyColor(signalFamily(p.signal)) })));
      const side = new THREE.MeshStandardMaterial({ color: '#111827', metalness: 0.3, roughness: 0.7 });
      const frontTex = tex(d.rack.face === 'front' ? 'front' : 'rear');
      const backTex = tex(d.rack.face === 'front' ? 'rear' : 'front');
      const mats = [side, side, side, side, new THREE.MeshStandardMaterial({ map: frontTex }), new THREE.MeshStandardMaterial({ map: backTex })];
      if (d.rack.face === 'rear') [mats[4], mats[5]] = [mats[5], mats[4]];
      const box = new THREE.Mesh(new THREE.BoxGeometry(w, h, depth), mats);
      const x = half ? (d.rack.side === 'right' ? INNER_W / 4 : -INNER_W / 4) : 0;
      box.position.set(x, (d.rack.u - 1) * U + h / 2 + 1.5, zFront);
      scene.add(box);
      if (m?.rack?.mountable !== false && !half) {
        // Full-width front panel (with rack ears) carries the labelled face so it is not hidden behind a blank plate.
        const panelTex = labelTexture([`${d.tag}`, `${m?.manufacturer ?? ''} ${m?.model ?? ''}`.trim()], RACK_W, h, ports.filter((p) => (p.layout?.face ?? 'rear') === d.rack!.face).map((p) => ({ x: 0.03 + (p.layout?.x ?? 0.5) * 0.94, y: p.layout?.y ?? 0.5, color: familyColor(signalFamily(p.signal)) })));
        const plain = new THREE.MeshStandardMaterial({ color: '#1f2937' });
        const faceMat = new THREE.MeshStandardMaterial({ map: panelTex });
        const earMats = [plain, plain, plain, plain, d.rack.face === 'front' ? faceMat : plain, d.rack.face === 'front' ? plain : faceMat];
        const ear = new THREE.Mesh(new THREE.BoxGeometry(RACK_W, h, 3), earMats);
        ear.position.set(0, box.position.y, d.rack.face === 'front' ? D / 2 + 2 : -D / 2 - 2);
        scene.add(ear);
      }
    }

    let raf = 0;
    const loop = () => {
      raf = requestAnimationFrame(loop);
      controls.update();
      renderer.render(scene, cam);
    };
    loop();
    const onResize = () => {
      const w2 = el.clientWidth, h2 = el.clientHeight;
      cam.aspect = w2 / h2;
      cam.updateProjectionMatrix();
      renderer.setSize(w2, h2);
    };
    window.addEventListener('resize', onResize);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', onResize);
      controls.dispose();
      renderer.dispose();
      scene.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.geometry.dispose();
          for (const mm of Array.isArray(o.material) ? o.material : [o.material]) {
            (mm as THREE.MeshStandardMaterial).map?.dispose();
            mm.dispose();
          }
        }
      });
      el.removeChild(renderer.domElement);
    };
  }, [project, rack]);

  useEffect(() => {
    const c = camRef.current;
    if (!c) return;
    const z = view === 'front' ? c.depth / 2 + Math.max(900, c.h * 1.5) : -(c.depth / 2 + Math.max(900, c.h * 1.5));
    c.cam.position.set(view === 'front' ? 500 : -500, c.h * 0.6, z);
    c.controls.target.set(0, c.h / 2, 0);
    c.controls.update();
  }, [view]);

  if (!rack) return null;
  return (
    <Modal title={`3D view - ${rack.name} (${rack.units}U)`} onClose={() => closeDialog('rack3d')} wide="xl">
      <div className="row">
        <div className="seg small">
          <button className={view === 'front' ? 'on' : ''} onClick={() => setView('front')}>
            Front
          </button>
          <button className={view === 'rear' ? 'on' : ''} onClick={() => setView('rear')}>
            Rear
          </button>
        </div>
        <span className="muted small">Drag to orbit, scroll to zoom, right-drag to pan.</span>
      </div>
      <div ref={host} className="three-host" />
    </Modal>
  );
}
