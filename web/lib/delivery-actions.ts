'use server';

import type { CourierProfile, CourierStatus, CourierVehicle, DeliveryView, OpenDeliveryRequest } from '@bara/shared';
import { apiFetch, errorMessage } from './api';
import { getClientIp, getSessionToken } from './session';

// Puente entre el navegador y la API de entregas: el token sigue en la cookie httpOnly.

export type ActionResult<T> = { ok: true; data: T } | { ok: false; message: string; fields?: Record<string, string> };

const isId = (id: string) => /^[a-f0-9]{24}$/i.test(id);
const EXPIRED = { ok: false as const, message: 'Tu sesión expiró. Vuelve a entrar.' };

async function call<T>(path: string, method: 'GET' | 'POST' | 'PUT' | 'PATCH' = 'GET', body?: unknown): Promise<ActionResult<T>> {
  const token = await getSessionToken();
  if (!token) return EXPIRED;
  const res = await apiFetch<T>(path, { method, body, token, clientIp: await getClientIp() });
  if (res.ok) return { ok: true, data: res.data };
  if (res.status === 401) return EXPIRED;
  return {
    ok: false,
    message: res.error.fields ? Object.values(res.error.fields)[0] : errorMessage(res.error),
    fields: res.error.fields,
  };
}

// ── Modo repartidor ──

export async function getCourierAction() {
  return call<{ courier: CourierProfile | null }>('/couriers/me');
}

export interface CourierInput {
  vehicle: CourierVehicle;
  zoneLat: number;
  zoneLng: number;
  zoneLabel?: string;
  radiusKm: number;
}

export async function saveCourierAction(input: CourierInput) {
  return call<{ courier: CourierProfile }>('/couriers/me', 'PUT', {
    vehicle: input.vehicle,
    zoneLat: input.zoneLat,
    zoneLng: input.zoneLng,
    ...(input.zoneLabel?.trim() && { zoneLabel: input.zoneLabel.trim() }),
    radiusKm: input.radiusKm,
  });
}

export async function setCourierStatusAction(status: CourierStatus) {
  return call<{ courier: CourierProfile }>('/couriers/me/status', 'PATCH', { status });
}

export async function listOpenDeliveriesAction() {
  return call<{ requests: OpenDeliveryRequest[]; status: CourierStatus | null }>('/deliveries/open');
}

export async function listMyDeliveriesAction() {
  return call<{ active: DeliveryView[]; recent: DeliveryView[] }>('/deliveries/mine');
}

// ── Pedir y seguir una entrega ──

export interface DeliveryRequestInput {
  pickupLat: number;
  pickupLng: number;
  pickupLabel: string;
  dropoffLat: number;
  dropoffLng: number;
  dropoffLabel: string;
  fee: number;
  notes?: string;
}

export async function requestDeliveryAction(dealId: string, input: DeliveryRequestInput) {
  if (!isId(dealId)) return { ok: false as const, message: 'Trato inválido' };
  return call<DeliveryView>(`/deals/${dealId}/delivery`, 'POST', {
    ...input,
    notes: input.notes?.trim() || undefined,
  });
}

export async function getDealDeliveryAction(dealId: string) {
  if (!isId(dealId)) return { ok: false as const, message: 'Trato inválido' };
  return call<{ delivery: DeliveryView | null }>(`/deals/${dealId}/delivery`);
}

export async function getDeliveryAction(id: string) {
  if (!isId(id)) return { ok: false as const, message: 'Entrega no encontrada' };
  return call<DeliveryView>(`/deliveries/${id}`);
}

export type DeliveryStep = 'accept' | 'release' | 'pickup' | 'deliver' | 'cancel';
const STEPS: DeliveryStep[] = ['accept', 'release', 'pickup', 'deliver', 'cancel'];

export async function deliveryStepAction(id: string, step: DeliveryStep) {
  if (!isId(id) || !STEPS.includes(step)) return { ok: false as const, message: 'Acción inválida' };
  return call<DeliveryView>(`/deliveries/${id}/${step}`, 'POST');
}

/** Posición del repartidor en ruta (la manda su navegador cada ~5 s mientras va en camino). */
export async function sendTrackPingAction(id: string, lat: number, lng: number) {
  if (!isId(id) || !Number.isFinite(lat) || !Number.isFinite(lng)) return { ok: false as const, message: 'Ubicación inválida' };
  return call<{ ok: boolean }>(`/deliveries/${id}/ping`, 'POST', { lat, lng });
}
