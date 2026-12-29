// Qué se dibuja en el mapa:
//   Publicaciones  ícono 3D de su categoría con su etiqueta (imágenes en public/map-icons)
//   Repartidores   base hexagonal con un rombo encima, en extrusiones nativas de MapLibre
import type { CardKind } from '@bara/shared';
import type { FeatureCollection, Polygon, Point } from 'geojson';

export const KIND_COLOR: Record<CardKind, string> = {
  SALE: '#fcd34d',
  RENT: '#c9b8ff',
  SERVICE: '#f9a8d4',
  BARTER: '#5eead4',
};
/**
 * Ícono de cada categoría: el único lugar donde se decide qué imagen usa el mapa.
 * La etiqueta ya viene dibujada en la imagen; `label` es el mismo texto, para filtros y tarjetas.
 */
export const MAP_ICON: Record<CardKind, { name: string; label: string }> = {
  SALE: { name: 'venta', label: 'Venta' },
  RENT: { name: 'renta', label: 'Renta' },
  BARTER: { name: 'intercambio', label: 'Intercambio' },
  SERVICE: { name: 'servicios', label: 'Servicios' },
};
/** Tu ubicación. No es una categoría: la dibuja userMarker.ts, solo en tu pantalla. */
export const MY_LOCATION_ICON = 'mi-ubicacion';
/** Imagen normal (144 px) o doble (288 px) según la densidad de la pantalla. */
export const iconUrl = (name: string, scale: 1 | 2) => `/map-icons/${name}${scale === 2 ? '@2x' : ''}.webp`;

export const COURIER_COLOR = '#ff1744';

type Ring = [number, number][];

interface FigureProps {
  fid: string;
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

type Part = { ring: Ring; color: string; base: number; top: number };

function courierParts(lng: number, lat: number, S: number): Part[] {
  return [
    { ring: regular(lng, lat, 17 * S, 6), color: '#7a0a22', base: 0, top: 4 * S },
    { ring: regular(lng, lat, 9 * S, 4), color: COURIER_COLOR, base: 8 * S, top: 38 * S },
  ];
}

interface CourierPoint {
  id: string;
  lat: number;
  lng: number;
}

/** Repartidores en 3D. El elegido crece y se aclara. */
export function buildCouriers(couriers: CourierPoint[], selectedId: string | null = null): FeatureCollection<Polygon, FigureProps> {
  return {
    type: 'FeatureCollection',
    features: couriers.flatMap((c) =>
      courierParts(c.lng, c.lat, c.id === selectedId ? 1.35 : 1).map((p) => ({
        type: 'Feature' as const,
        geometry: { type: 'Polygon' as const, coordinates: [p.ring] },
        properties: { fid: c.id, color: c.id === selectedId ? '#ffffff' : p.color, base: p.base, top: p.top },
      })),
    ),
  };
}

/** Un punto por publicación o repartidor (ícono, zona de toque y grupos). */
export function buildPoints(list: (CourierPoint & { kind?: CardKind })[]): FeatureCollection<Point, { fid: string; kind: string }> {
  return {
    type: 'FeatureCollection',
    features: list.map((p) => ({
      type: 'Feature' as const,
      geometry: { type: 'Point' as const, coordinates: [p.lng, p.lat] },
      properties: { fid: p.id, kind: p.kind ?? 'COURIER' },
    })),
  };
}
