// Figuras 3D del mapa, hechas con extrusiones nativas de MapLibre (GPU, sin Three.js):
// cada figura son unos cuantos polígonos con base y altura. Ligero aunque haya cientos.
//
//   Venta       caja con tapa flotante (amarillo)
//   Renta       torre escalonada de dos pisos (lavanda)
//   Chamba      columna octagonal con anillo arriba (rosa)
//   Intercambio dos barras que se cruzan a distinta altura: "ofrezco" (menta) abajo y "busco" (violeta) arriba
//   Repartidor  base hexagonal con un rombo encima (rojo de la marca)
import type { CardKind, MapCourier, MapItem } from '@bara/shared';
import type { FeatureCollection, Polygon, Point } from 'geojson';

export const KIND_COLOR: Record<CardKind, string> = {
  SALE: '#fcd34d',
  RENT: '#c9b8ff',
  SERVICE: '#f9a8d4',
  BARTER: '#5eead4',
};
export const BARTER_WANTS_COLOR = '#bb86fc';
export const COURIER_COLOR = '#ff1744';

export type FigureKind = CardKind | 'COURIER';
type Ring = [number, number][];

interface FigureProps {
  fid: string;
  ftype: 'item' | 'courier';
  color: string;
  base: number;
  top: number;
}

const M_PER_DEG = 111_320;

/** Polígono regular de `sides` lados y `r` metros, girado `rot` radianes. */
function regular(lng: number, lat: number, r: number, sides: number, rot = 0): Ring {
  const kx = 1 / (M_PER_DEG * Math.cos((lat * Math.PI) / 180));
  const ky = 1 / M_PER_DEG;
  const ring: Ring = [];
  for (let i = 0; i < sides; i++) {
    const a = rot + (i / sides) * Math.PI * 2;
    ring.push([lng + Math.cos(a) * r * kx, lat + Math.sin(a) * r * ky]);
  }
  ring.push(ring[0]);
  return ring;
}

/** Barra de `len` × `w` metros centrada en el punto, girada `angle` radianes. */
function bar(lng: number, lat: number, len: number, w: number, angle: number): Ring {
  const kx = 1 / (M_PER_DEG * Math.cos((lat * Math.PI) / 180));
  const ky = 1 / M_PER_DEG;
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  const pts: [number, number][] = [
    [-len / 2, -w / 2],
    [len / 2, -w / 2],
    [len / 2, w / 2],
    [-len / 2, w / 2],
  ];
  const ring = pts.map(([x, y]) => [lng + (x * c - y * s) * kx, lat + (x * s + y * c) * ky] as [number, number]);
  ring.push(ring[0]);
  return ring;
}

type Part = { ring: Ring; color: string; base: number; top: number };

function parts(kind: FigureKind, lng: number, lat: number, scale: number): Part[] {
  const S = scale;
  switch (kind) {
    case 'SALE':
      return [
        { ring: regular(lng, lat, 15 * S, 4, Math.PI / 4), color: KIND_COLOR.SALE, base: 0, top: 30 * S },
        { ring: regular(lng, lat, 18 * S, 4, Math.PI / 4), color: '#fff3c4', base: 36 * S, top: 40 * S },
      ];
    case 'RENT':
      return [
        { ring: regular(lng, lat, 15 * S, 6), color: KIND_COLOR.RENT, base: 0, top: 26 * S },
        { ring: regular(lng, lat, 9 * S, 6), color: '#e9e2ff', base: 26 * S, top: 46 * S },
      ];
    case 'SERVICE':
      return [
        { ring: regular(lng, lat, 11 * S, 8, Math.PI / 8), color: KIND_COLOR.SERVICE, base: 0, top: 48 * S },
        { ring: regular(lng, lat, 17 * S, 8, Math.PI / 8), color: '#ffd6ec', base: 50 * S, top: 55 * S },
      ];
    case 'BARTER':
      return [
        { ring: bar(lng, lat, 52 * S, 10 * S, Math.PI / 4), color: KIND_COLOR.BARTER, base: 10 * S, top: 22 * S },
        { ring: bar(lng, lat, 52 * S, 10 * S, -Math.PI / 4), color: BARTER_WANTS_COLOR, base: 28 * S, top: 40 * S },
        { ring: regular(lng, lat, 5 * S, 6), color: '#f5f3ff', base: 0, top: 40 * S },
      ];
    case 'COURIER':
      return [
        { ring: regular(lng, lat, 17 * S, 6), color: '#7a0a22', base: 0, top: 4 * S },
        { ring: regular(lng, lat, 9 * S, 4), color: COURIER_COLOR, base: 8 * S, top: 38 * S },
      ];
  }
}

export interface FigureInput {
  fid: string;
  ftype: 'item' | 'courier';
  kind: FigureKind;
  lat: number;
  lng: number;
}

export const figureInputs = (items: MapItem[], couriers: MapCourier[]): FigureInput[] => [
  ...items.map((i) => ({ fid: i.id, ftype: 'item' as const, kind: i.kind, lat: i.lat, lng: i.lng })),
  ...couriers.map((c) => ({ fid: c.id, ftype: 'courier' as const, kind: 'COURIER' as const, lat: c.lat, lng: c.lng })),
];

/** Polígonos extruidos. La figura elegida crece y se aclara. */
export function buildFigures(inputs: FigureInput[], selectedId: string | null): FeatureCollection<Polygon, FigureProps> {
  return {
    type: 'FeatureCollection',
    features: inputs.flatMap((f) =>
      parts(f.kind, f.lng, f.lat, f.fid === selectedId ? 1.35 : 1).map((p) => ({
        type: 'Feature' as const,
        geometry: { type: 'Polygon' as const, coordinates: [p.ring] },
        properties: {
          fid: f.fid,
          ftype: f.ftype,
          color: f.fid === selectedId ? '#ffffff' : p.color,
          base: p.base,
          top: p.top,
        },
      })),
    ),
  };
}

/** Puntos para el brillo neón en el piso, la zona de toque y los grupos al alejar. */
export function buildPoints(inputs: FigureInput[]): FeatureCollection<Point, { fid: string; ftype: string; color: string }> {
  return {
    type: 'FeatureCollection',
    features: inputs.map((f) => ({
      type: 'Feature' as const,
      geometry: { type: 'Point' as const, coordinates: [f.lng, f.lat] },
      properties: { fid: f.fid, ftype: f.ftype, color: f.kind === 'COURIER' ? COURIER_COLOR : KIND_COLOR[f.kind] },
    })),
  };
}
