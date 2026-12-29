// Capas de los íconos 3D de categoría (venta, renta, intercambio, servicios).
import type { CardKind, MapItem } from '@bara/shared';
import type { ExpressionSpecification, GeoJSONSource, Map as MLMap } from 'maplibre-gl';
import { iconUrl, KIND_COLOR, MAP_ICON } from './figures';
import type { Box } from './userMarker';

const KINDS = Object.keys(MAP_ICON) as CardKind[];
const SOURCE = 'pins';
const iconLayer = (k: CardKind) => `pin-${k}`;

/** Capa más baja de las publicaciones (debajo va el círculo de tu ubicación). */
export const LOWEST_PIN_LAYER = 'pin-dot';
/** Capas que responden al toque. */
export const PIN_LAYERS = [...KINDS.map(iconLayer), LOWEST_PIN_LAYER];
/** Categoría del ícono tocado. */
export const kindOfLayer = (id: string) => KINDS.find((k) => iconLayer(k) === id);

/** Tamaño de la imagen en px CSS (los archivos miden 1.5x y 3x). */
const W = 96;
const H = 84;
/** El punto del mapa cae al centro del objeto, no al centro de la imagen (que incluye la etiqueta). */
const CENTER_Y = 11;
/** Contador amarillo, arriba a la derecha del objeto (px sobre la imagen). */
const BADGE = { x: 77, y: 12, r: 10, text: 12 };
/** Separación entre íconos que comparten zona. */
const GAP = { x: 88, y: 78 };
/** Tamaño por zoom. Nunca baja de 0.95 para que la etiqueta se lea. */
const SIZES: [zoom: number, scale: number][] = [
  [11, 0.95],
  [14, 1],
  [16, 1.12],
  [18, 1.3],
];
/** El ícono elegido se ve más grande. */
const SELECTED = 1.25;

function scaleAt(zoom: number) {
  const next = SIZES.findIndex(([z]) => z >= zoom);
  if (next === 0) return SIZES[0][1];
  if (next < 0) return SIZES[SIZES.length - 1][1];
  const [[z0, s0], [z1, s1]] = [SIZES[next - 1], SIZES[next]];
  return s0 + ((zoom - z0) / (z1 - z0)) * (s1 - s0);
}

/**
 * Un grupo muestra el ícono de cada categoría que contiene, uno junto a otro: ninguna queda escondida.
 * Lugar de cada uno según cuántas categorías hay (en celdas, medido desde el centro del grupo).
 */
const LAYOUTS: Record<number, [number, number][]> = {
  1: [[0, 0]],
  2: [[-0.5, 0], [0.5, 0]],
  3: [[-0.5, -0.5], [0.5, -0.5], [0, 0.5]],
  4: [[-0.5, -0.5], [0.5, -0.5], [-0.5, 0.5], [0.5, 0.5]],
};
type Counts = Partial<Record<CardKind, number>>;

function slot(kind: CardKind, counts: Counts): [number, number] {
  const present = KINDS.filter((k) => (counts[k] ?? 0) > 0);
  const [x, y] = LAYOUTS[present.length]?.[present.indexOf(kind)] ?? [0, 0];
  return [x * GAP.x, y * GAP.y];
}

/** Qué categorías trae el grupo, como número: cada categoría es un bit. */
const mask = ['+', ...KINDS.map((k, i) => ['case', ['>', ['get', k], 0], 1 << i, 0])];
/** Valor [x, y] según la combinación de categorías presentes. */
const bySlot = (kind: CardKind, value: (at: [number, number]) => [number, number]) => {
  const cases = Array.from({ length: (1 << KINDS.length) - 1 }, (_, i) => i + 1).flatMap((m) => {
    const counts = Object.fromEntries(KINDS.map((k, i) => [k, (m >> i) & 1]));
    return [m, ['literal', value(slot(kind, counts))]];
  });
  return ['match', mask, ...cases, ['literal', value([0, 0])]] as unknown as ExpressionSpecification;
};

const isSelected = (kind: CardKind) => ['==', ['get', 'selected'], KINDS.indexOf(kind) + 1];
const byZoom = (kind: CardKind, k: number) =>
  [
    'interpolate',
    ['linear'],
    ['zoom'],
    ...SIZES.flatMap(([z, s]) => [z, ['case', isSelected(kind), s * k * SELECTED, s * k]]),
  ] as unknown as ExpressionSpecification;

export function addPinSource(map: MLMap) {
  map.addSource(SOURCE, {
    type: 'geojson',
    data: { type: 'FeatureCollection', features: [] },
    cluster: true,
    clusterRadius: 175,
    // Se agrupa en todos los zooms: varias publicaciones pueden compartir la misma zona aproximada.
    maxzoom: 23,
    clusterMaxZoom: 22,
    clusterProperties: {
      ...Object.fromEntries(KINDS.map((k) => [k, ['+', ['get', k]]])),
      selected: ['max', ['get', 'selected']],
    },
  });
  // Respaldo mientras cargan las imágenes, o si no cargan.
  map.addLayer({
    id: LOWEST_PIN_LAYER,
    type: 'circle',
    source: SOURCE,
    paint: {
      'circle-color': ['match', ['get', 'kind'], ...KINDS.flatMap((k) => [k, KIND_COLOR[k]]), '#bb86fc'] as unknown as ExpressionSpecification,
      'circle-radius': 7,
      'circle-stroke-color': '#0b0618',
      'circle-stroke-width': 2,
    },
  });
}

export function setPins(map: MLMap, items: MapItem[], selectedId: string | null) {
  (map.getSource(SOURCE) as GeoJSONSource | undefined)?.setData({
    type: 'FeatureCollection',
    features: items.map((i) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [i.lng, i.lat] },
      properties: {
        fid: i.id,
        kind: i.kind,
        ...Object.fromEntries(KINDS.map((k) => [k, k === i.kind ? 1 : 0])),
        selected: i.id === selectedId ? KINDS.indexOf(i.kind) + 1 : 0,
      },
    })),
  });
}

/** Lugar que ocupan en pantalla los íconos visibles, para no taparlos con «MI UBICACIÓN». */
export function pinBoxes(map: MLMap): Box[] {
  const s = scaleAt(map.getZoom());
  return map.queryRenderedFeatures({ layers: PIN_LAYERS.filter((l) => map.getLayer(l)) }).map((f) => {
    const { x, y } = map.project((f.geometry as GeoJSON.Point).coordinates as [number, number]);
    const kind = kindOfLayer(f.layer.id);
    if (!kind) return [x - 10, y - 10, x + 10, y + 10];
    const [dx, dy] = slot(kind, f.properties as Counts);
    const [cx, cy] = [x + dx * s, y + dy * s];
    return [cx - 46 * s, cy - 30 * s, cx + 46 * s, cy + 48 * s];
  });
}

export function setPinOpacity(map: MLMap, opacity: number) {
  for (const k of KINDS) {
    if (!map.getLayer(iconLayer(k))) continue;
    map.setPaintProperty(iconLayer(k), 'icon-opacity', opacity);
    map.setPaintProperty(iconLayer(k), 'text-opacity', opacity);
  }
}

/** Carga las imágenes y agrega los íconos bajo la capa `below`. `alive` evita tocar un mapa ya desmontado. */
export async function addPinIcons(map: MLMap, below: string, alive: () => boolean) {
  const size = window.devicePixelRatio >= 1.5 ? 2 : 1;
  const images = await Promise.all(KINDS.map(async (kind) => ({ kind, img: (await map.loadImage(iconUrl(MAP_ICON[kind].name, size))).data })));
  if (!alive()) return;
  const pixelRatio = size * 1.5;
  for (const { kind, img } of images) {
    const { name } = MAP_ICON[kind];
    map.addImage(name, draw(pixelRatio, img, false), { pixelRatio });
    map.addImage(`${name}-grupo`, draw(pixelRatio, img, true), { pixelRatio });
    const count: ExpressionSpecification = ['get', kind];
    map.addLayer(
      {
        id: iconLayer(kind),
        type: 'symbol',
        source: SOURCE,
        filter: ['>', count, 0],
        layout: {
          'icon-image': ['case', ['>', count, 1], `${name}-grupo`, name],
          'icon-size': byZoom(kind, 1),
          'icon-offset': bySlot(kind, ([x, y]) => [x, y + CENTER_Y]),
          'icon-allow-overlap': true,
          'text-field': ['case', ['>', count, 99], '99+', ['>', count, 1], ['to-string', count], ''],
          'text-font': ['Noto Sans Bold'],
          'text-size': byZoom(kind, BADGE.text),
          // El texto se mide en "em": así acompaña al contador en cualquier zoom.
          'text-offset': bySlot(kind, ([x, y]) => [(x + BADGE.x - W / 2) / BADGE.text, (y + BADGE.y - H / 2 + CENTER_Y) / BADGE.text]),
          'text-allow-overlap': true,
        },
        paint: { 'text-color': '#121212' },
      },
      below,
    );
  }
  map.setLayoutProperty(LOWEST_PIN_LAYER, 'visibility', 'none');
}

/** Ícono listo para el mapa; con `badge`, el círculo amarillo donde va el número del grupo. */
function draw(ratio: number, img: CanvasImageSource, badge: boolean) {
  const canvas = document.createElement('canvas');
  canvas.width = W * ratio;
  canvas.height = H * ratio;
  const c = canvas.getContext('2d')!;
  c.scale(ratio, ratio);
  c.drawImage(img, 0, 0, W, H);
  if (badge) {
    c.beginPath();
    c.arc(BADGE.x, BADGE.y, BADGE.r, 0, Math.PI * 2);
    c.fillStyle = '#fdd835';
    c.fill();
    c.lineWidth = 2;
    c.strokeStyle = '#0b0618';
    c.stroke();
  }
  return c.getImageData(0, 0, canvas.width, canvas.height);
}
