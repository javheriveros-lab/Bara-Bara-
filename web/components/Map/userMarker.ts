// Marcador "MI UBICACIÓN": ícono 3D cuya punta señala tu lugar. Si ahí hay un ícono de categoría,
// el pin se hace a un lado y deja un punto con una línea en el lugar exacto.
import type { Map as MLMap } from 'maplibre-gl';
import { iconUrl, MY_LOCATION_ICON } from './figures';
import styles from './UserMarker.module.css';

/** Rectángulo en px dentro del mapa: [izquierda, arriba, derecha, abajo]. */
export type Box = [number, number, number, number];

/** Lado de la imagen en px. Igual que los íconos de categoría a zoom de colonia. */
const SIZE = 104;
/** Espacio que ocupa un ícono (pin, disco y etiqueta) medido desde su punto en el mapa. */
export const iconBox = (x: number, y: number, size: number): Box => [x - size * 0.48, y - size * 0.62, x + size * 0.48, y + size * 0.36];

/** Lugares posibles para el pin: el centro y luego 12 direcciones cada vez más lejos. */
const SPOTS: [number, number][] = [
  [0, 0],
  ...[36, 60, 84, 108, 132].flatMap((r) =>
    Array.from({ length: 12 }, (_, i): [number, number] => {
      const a = (i / 12) * 2 * Math.PI;
      return [Math.round(Math.cos(a) * r), Math.round(Math.sin(a) * r)];
    }),
  ),
];
/** Solo cambia de lugar si gana algo claro: así no brinca con cada movimiento pequeño. */
const STICKY = 30;

const overlap = (a: Box, b: Box) =>
  Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));

export function buildUserMarker() {
  const root = document.createElement('div');
  root.className = styles.marker;
  const part = (name: 'pulse' | 'line' | 'core') => {
    const el = document.createElement('span');
    el.className = styles[name];
    return el;
  };
  const img = document.createElement('img');
  img.className = styles.icon;
  img.alt = '';
  img.width = img.height = SIZE;
  img.draggable = false;
  // Sin imagen (mala señal) queda el punto blanco con aro violeta.
  img.addEventListener('load', () => (root.dataset.icon = 'on'));
  img.srcset = `${iconUrl(MY_LOCATION_ICON, 1)} 1x, ${iconUrl(MY_LOCATION_ICON, 2)} 2x`;
  img.src = iconUrl(MY_LOCATION_ICON, 1);
  root.append(part('pulse'), part('line'), img, part('core'));
  return root;
}

/** Acomoda el pin donde menos estorbe a los íconos, a los controles y a la orilla del mapa. */
export function placeUserMarker(map: MLMap, root: HTMLElement, at: { x: number; y: number }, obstacles: Box[]) {
  const container = map.getContainer();
  const frame = container.getBoundingClientRect();
  if (at.x < 0 || at.y < 0 || at.x > frame.width || at.y > frame.height) return;
  // Controles y créditos del mapa, más lo que la página pone encima (tarjeta, avisos, ayuda).
  const overlays = [...(container.parentElement?.children ?? [])].filter((el) => el !== container && !el.ariaHidden);
  const controls = [...container.querySelectorAll('.maplibregl-ctrl'), ...overlays].map((el): Box => {
    const r = el.getBoundingClientRect();
    return [r.left - frame.left, r.top - frame.top, r.right - frame.left, r.bottom - frame.top];
  });
  const blocked = [...obstacles, ...controls];
  const cost = ([dx, dy]: [number, number]) => {
    const box = iconBox(at.x + dx, at.y + dy, SIZE);
    const outside = SIZE * 0.96 * SIZE * 0.98 - overlap(box, [0, 0, frame.width, frame.height]);
    return blocked.reduce((sum, b) => sum + overlap(box, b), outside) + Math.hypot(dx, dy);
  };
  const now: [number, number] = [Number(root.dataset.dx ?? 0), Number(root.dataset.dy ?? 0)];
  const best = SPOTS.reduce((a, b) => (cost(b) < cost(a) ? b : a));
  const [dx, dy] = cost(now) <= cost(best) + STICKY ? now : best;
  root.dataset.dx = String(dx);
  root.dataset.dy = String(dy);
  root.toggleAttribute('data-aside', dx !== 0 || dy !== 0);
  root.style.setProperty('--dx', `${dx}px`);
  root.style.setProperty('--dy', `${dy}px`);
  root.style.setProperty('--len', `${Math.hypot(dx, dy)}px`);
  root.style.setProperty('--angle', `${Math.atan2(dy, dx)}rad`);
}
