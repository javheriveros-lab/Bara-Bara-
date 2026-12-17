// Geometría y privacidad del mapa. Espejo en backend/src/modules/geo/geo.ts (el backend compila
// a CommonJS y no importa este paquete): mantener las dos copias iguales.
//
// Regla de privacidad: ningún punto público es un domicilio. Las publicaciones y las zonas de los
// repartidores se guardan "encajadas" en una cuadrícula de ~330 m y, al mostrarse, cada figura se
// desplaza un poco dentro de su celda (siempre igual para el mismo id) para que no se amontonen.

export interface LatLng {
  lat: number;
  lng: number;
}

/** Tamaño de la celda de privacidad: 0.003° ≈ 330 m en latitud (algo menos en longitud en CDMX). */
export const PRIVACY_GRID_DEG = 0.003;

/** Caja amplia que cubre México: fuera de ella, el punto se rechaza. */
export const MX_BOUNDS = { minLat: 14, maxLat: 33, minLng: -118.5, maxLng: -86 } as const;

export const inMexico = ({ lat, lng }: LatLng) =>
  lat >= MX_BOUNDS.minLat && lat <= MX_BOUNDS.maxLat && lng >= MX_BOUNDS.minLng && lng <= MX_BOUNDS.maxLng;

/** Centro de la celda de ~330 m que contiene el valor (lat o lng). */
export const snapToGrid = (deg: number) =>
  Math.round((Math.floor(deg / PRIVACY_GRID_DEG) + 0.5) * PRIVACY_GRID_DEG * 1e6) / 1e6;

/** Distancia en km (haversine). */
export function distanceKm(a: LatLng, b: LatLng): number {
  const R = 6371;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** "a unos 800 m" / "a unos 2.4 km": siempre aproximado, redondeado a 100 m. */
export function formatApproxDistance(km: number): string {
  if (km < 0.15) return 'muy cerca';
  if (km < 1) return `a unos ${Math.round(km * 10) * 100} m`;
  return `a unos ${km < 10 ? km.toFixed(1) : Math.round(km)} km`;
}
