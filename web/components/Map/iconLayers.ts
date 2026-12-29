// Capas de los íconos 3D de categoría (venta, renta, intercambio, servicios).
import type { CardKind, MapItem } from '@bara/shared';
import type { ExpressionSpecification, GeoJSONSource, Map as MLMap } from 'maplibre-gl';
import { buildPoints, iconUrl, KIND_COLOR, MAP_ICON } from './figures';
import { type Box, iconBox } from './userMarker';

const KINDS = Object.keys(MAP_ICON) as CardKind[];
/** Cada categoría se agrupa por separado: así un grupo siempre muestra su propio ícono con contador. */
const sourceOf = (k: CardKind) => `pins-${k}`;
const iconLayer = (k: CardKind) => `pin-${k}`;
const dotLayer = (k: CardKind) => `pin-dot-${k}`;

/** Capa más baja de las publicaciones (debajo va el círculo de tu ubicación). */
export const LOWEST_PIN_LAYER = dotLayer(KINDS[0]);
/** Capas que responden al toque. */
export const PIN_LAYERS = ['pin-selected', ...KINDS.map(iconLayer), ...KINDS.map(dotLayer)];

/** Lado del ícono en px CSS dentro del archivo 1x. */
const BASE = 144;
/** El punto real cae al centro del disco, no al centro de la imagen (que incluye la etiqueta). */
const ICON_OFFSET: [number, number] = [0, -18];
/** Contador amarillo, arriba a la derecha del disco (px sobre la imagen). */
const BADGE = { x: 121, y: 45, r: 18, text: 19 };
/** Tamaño en pantalla por zoom. Nunca baja de 92 px para que la etiqueta se lea. */
const SIZES: [zoom: number, px: number][] = [
  [11, 92],
  [14, 100],
  [16, 116],
  [18, 136],
];
/** El ícono elegido se ve más grande. */
const SELECTED_SCALE = 1.18;
const byZoom = (k: number) =>
  ['interpolate', ['linear'], ['zoom'], ...SIZES.flatMap(([z, px]) => [z, px * k])] as unknown as ExpressionSpecification;

function sizeAt(zoom: number) {
  const next = SIZES.findIndex(([z]) => z >= zoom);
  if (next === 0) return SIZES[0][1];
  if (next < 0) return SIZES[SIZES.length - 1][1];
  const [[z0, p0], [z1, p1]] = [SIZES[next - 1], SIZES[next]];
  return p0 + ((zoom - z0) / (z1 - z0)) * (p1 - p0);
}

const isCluster: ExpressionSpecification = ['has', 'point_count'];

const EMPTY = { type: 'FeatureCollection' as const, features: [] };

/** Fuentes y puntos de respaldo: se ven si un ícono no cabe o si su imagen no cargó. */
export function addPinSources(map: MLMap) {
  map.addSource('pin-selected', { type: 'geojson', data: EMPTY });
  for (const k of KINDS) {
    map.addSource(sourceOf(k), {
      type: 'geojson',
      data: EMPTY,
      cluster: true,
      clusterRadius: 115,
      // Se agrupa en todos los zooms: varias publicaciones pueden compartir la misma zona aproximada.
      maxzoom: 23,
      clusterMaxZoom: 22,
    });
    map.addLayer({
      id: dotLayer(k),
      type: 'circle',
      source: sourceOf(k),
      paint: { 'circle-color': KIND_COLOR[k], 'circle-radius': ['case', isCluster, 8, 6], 'circle-stroke-color': '#0b0618', 'circle-stroke-width': 2 },
    });
  }
}

/** Publicaciones del área. La elegida se dibuja aparte, encima y más grande. */
export function setPins(map: MLMap, items: MapItem[]) {
  for (const k of KINDS) (map.getSource(sourceOf(k)) as GeoJSONSource | undefined)?.setData(buildPoints(items.filter((i) => i.kind === k)));
}

export function setSelectedPin(map: MLMap, item: MapItem | undefined) {
  (map.getSource('pin-selected') as GeoJSONSource | undefined)?.setData(buildPoints(item ? [item] : []));
  for (const k of KINDS) if (map.getLayer(iconLayer(k))) map.setFilter(iconLayer(k), ['!=', ['get', 'fid'], item?.id ?? '']);
}

/** Lugar que ocupan en pantalla los íconos y puntos visibles, para no taparlos con «MI UBICACIÓN». */
export function pinBoxes(map: MLMap): Box[] {
  const size = sizeAt(map.getZoom());
  const layers = PIN_LAYERS.filter((l) => map.getLayer(l));
  return map.queryRenderedFeatures({ layers }).map((f) => {
    const { x, y } = map.project((f.geometry as GeoJSON.Point).coordinates as [number, number]);
    if (f.layer.id.startsWith('pin-dot')) return [x - 10, y - 10, x + 10, y + 10];
    return iconBox(x, y, f.layer.id === 'pin-selected' ? size * SELECTED_SCALE : size);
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
  const scale = window.devicePixelRatio >= 1.5 ? 2 : 1;
  const images = await Promise.all(KINDS.map(async (kind) => ({ kind, img: (await map.loadImage(iconUrl(MAP_ICON[kind].name, scale))).data })));
  if (!alive()) return;
  for (const { kind, img } of images) {
    const { name } = MAP_ICON[kind];
    map.addImage(name, draw(scale, img, false), { pixelRatio: scale });
    map.addImage(`${name}-grupo`, draw(scale, img, true), { pixelRatio: scale });
    map.addLayer(
      {
        id: iconLayer(kind),
        type: 'symbol',
        source: sourceOf(kind),
        layout: {
          'icon-image': ['case', isCluster, `${name}-grupo`, name],
          'icon-size': byZoom(1 / BASE),
          'icon-offset': ICON_OFFSET,
          'icon-padding': 0,
          'text-field': ['case', isCluster, ['case', ['>', ['get', 'point_count'], 99], '99+', ['to-string', ['get', 'point_count']]], ''],
          'text-font': ['Noto Sans Bold'],
          'text-size': byZoom(BADGE.text / BASE),
          // El texto se mide en "em": así acompaña al contador en cualquier zoom.
          'text-offset': [(BADGE.x - BASE / 2) / BADGE.text, (BADGE.y - BASE / 2 + ICON_OFFSET[1]) / BADGE.text],
          'text-padding': 0,
        },
        paint: { 'text-color': '#121212' },
      },
      below,
    );
  }
  map.addLayer(
    {
      id: 'pin-selected',
      type: 'symbol',
      source: 'pin-selected',
      layout: {
        'icon-image': ['match', ['get', 'kind'], ...KINDS.flatMap((k) => [k, MAP_ICON[k].name]), ''] as unknown as ExpressionSpecification,
        'icon-size': byZoom(SELECTED_SCALE / BASE),
        'icon-offset': ICON_OFFSET,
        'icon-allow-overlap': true,
      },
    },
    below,
  );
}

/** Ícono listo para el mapa; con `badge`, el círculo amarillo donde va el número del grupo. */
function draw(scale: number, img: CanvasImageSource, badge: boolean) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = BASE * scale;
  const c = canvas.getContext('2d')!;
  c.scale(scale, scale);
  c.drawImage(img, 0, 0, BASE, BASE);
  if (badge) {
    c.beginPath();
    c.arc(BADGE.x, BADGE.y, BADGE.r, 0, Math.PI * 2);
    c.fillStyle = '#fdd835';
    c.fill();
    c.lineWidth = 3;
    c.strokeStyle = '#0b0618';
    c.stroke();
  }
  return c.getImageData(0, 0, canvas.width, canvas.height);
}
