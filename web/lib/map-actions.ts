'use server';

import type { CardKind, MapResponse } from '@bara/shared';
import { apiFetch } from './api';
import { getClientIp } from './session';

export interface MapBounds {
  w: number;
  s: number;
  e: number;
  n: number;
}

const KINDS: CardKind[] = ['SALE', 'RENT', 'BARTER', 'SERVICE'];

/** Figuras del área visible. Público: no requiere sesión. null = sin conexión. */
export async function loadMapAction(bounds: MapBounds, kinds: CardKind[], couriers: boolean): Promise<MapResponse | null> {
  const nums = [bounds.w, bounds.s, bounds.e, bounds.n];
  if (!nums.every((n) => Number.isFinite(n))) return null;
  const safeKinds = kinds.filter((k) => KINDS.includes(k));
  const qs = new URLSearchParams({
    w: bounds.w.toFixed(5),
    s: bounds.s.toFixed(5),
    e: bounds.e.toFixed(5),
    n: bounds.n.toFixed(5),
    couriers: String(couriers),
  });
  if (safeKinds.length) qs.set('kinds', safeKinds.join(','));
  // Ningún tipo elegido: solo repartidores (si los pidió).
  if (!safeKinds.length && !couriers) return { items: [], couriers: [], truncated: false };
  const res = await apiFetch<MapResponse>(`/map?${qs}`, { clientIp: await getClientIp() });
  if (!res.ok) return null;
  return safeKinds.length ? res.data : { ...res.data, items: [] };
}
