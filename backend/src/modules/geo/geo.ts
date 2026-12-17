// Espejo de packages/shared/src/geo.ts (el backend compila a CommonJS y no importa el paquete TS).
// Mantener sincronizado: lo que se guarda aquí es lo que la web dibuja.
//
// Privacidad: los puntos públicos se guardan encajados en una cuadrícula de ~330 m, y al dibujarse
// cada figura se desplaza dentro de su celda de forma fija por id. Nunca se guarda ni se publica un domicilio.

export interface LatLng {
  lat: number;
  lng: number;
}

export const PRIVACY_GRID_DEG = 0.003;
export const MX_BOUNDS = { minLat: 14, maxLat: 33, minLng: -118.5, maxLng: -86 } as const;

export const inMexico = ({ lat, lng }: LatLng) =>
  lat >= MX_BOUNDS.minLat && lat <= MX_BOUNDS.maxLat && lng >= MX_BOUNDS.minLng && lng <= MX_BOUNDS.maxLng;

export const snapToGrid = (deg: number) =>
  Math.round((Math.floor(deg / PRIVACY_GRID_DEG) + 0.5) * PRIVACY_GRID_DEG * 1e6) / 1e6;

export function distanceKm(a: LatLng, b: LatLng): number {
  const R = 6371;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Hash estable de un id (FNV-1a) → [0, 1). */
function unit(id: string, salt: number): number {
  let h = 2166136261 ^ salt;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 4294967296;
}

/** Desplaza un punto ya encajado dentro de su celda (±40 % de la celda), siempre igual para el mismo id. */
export function jitter(point: LatLng, id: string): LatLng {
  const r = PRIVACY_GRID_DEG * 0.4;
  return {
    lat: Math.round((point.lat + (unit(id, 1) * 2 - 1) * r) * 1e6) / 1e6,
    lng: Math.round((point.lng + (unit(id, 2) * 2 - 1) * r) * 1e6) / 1e6,
  };
}

/**
 * Centro aproximado de colonias frecuentes (CDMX y zona conurbada), para ubicar publicaciones
 * anteriores al mapa que no tienen punto propio. Clave normalizada (sin acentos, minúsculas).
 * Si la colonia no está aquí, se usa el promedio de otras publicaciones con punto en esa colonia.
 */
export const COLONIA_CENTERS: Record<string, LatLng> = {
  'santa maria la ribera': { lat: 19.4519, lng: -99.1603 },
  iztacalco: { lat: 19.3953, lng: -99.0972 },
  tepito: { lat: 19.4459, lng: -99.1257 },
  doctores: { lat: 19.4184, lng: -99.1452 },
  portales: { lat: 19.3672, lng: -99.1453 },
  narvarte: { lat: 19.3917, lng: -99.1538 },
  roma: { lat: 19.4167, lng: -99.1617 },
  'roma norte': { lat: 19.4194, lng: -99.1614 },
  'roma sur': { lat: 19.4086, lng: -99.1611 },
  condesa: { lat: 19.4114, lng: -99.1739 },
  juarez: { lat: 19.4269, lng: -99.1597 },
  centro: { lat: 19.4326, lng: -99.1332 },
  'centro historico': { lat: 19.4326, lng: -99.1332 },
  'del valle': { lat: 19.3787, lng: -99.1665 },
  coyoacan: { lat: 19.3497, lng: -99.1622 },
  tlalpan: { lat: 19.2944, lng: -99.1661 },
  iztapalapa: { lat: 19.3576, lng: -99.0925 },
  'gustavo a. madero': { lat: 19.4823, lng: -99.1104 },
  azcapotzalco: { lat: 19.4847, lng: -99.1856 },
  'benito juarez': { lat: 19.3727, lng: -99.1564 },
  cuauhtemoc: { lat: 19.4337, lng: -99.1466 },
  'miguel hidalgo': { lat: 19.4329, lng: -99.2012 },
  'venustiano carranza': { lat: 19.4308, lng: -99.1014 },
  xochimilco: { lat: 19.2627, lng: -99.1038 },
  tlahuac: { lat: 19.2869, lng: -99.0048 },
  'alvaro obregon': { lat: 19.3587, lng: -99.2034 },
  nezahualcoyotl: { lat: 19.4006, lng: -99.0149 },
  ecatepec: { lat: 19.6018, lng: -99.0507 },
  tlalnepantla: { lat: 19.5405, lng: -99.1953 },
  naucalpan: { lat: 19.4785, lng: -99.2396 },
  'lindavista': { lat: 19.4876, lng: -99.1306 },
  'escandon': { lat: 19.4011, lng: -99.1793 },
  'tacubaya': { lat: 19.4031, lng: -99.1866 },
  'santa fe': { lat: 19.3594, lng: -99.2597 },
  'agricola oriental': { lat: 19.3956, lng: -99.0705 },
  'pantitlan': { lat: 19.4147, lng: -99.0717 },
};

export const normalizeColonia = (name: string) =>
  name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/^(col\.?|colonia)\s+/, '')
    .replace(/\s+/g, ' ')
    .trim();
