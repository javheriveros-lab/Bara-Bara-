// Entregas locales y mapa. Espejo de los enums de backend/prisma/schema.prisma.
// La entrega es un acuerdo entre vecinos: el repartidor cobra la tarifa acordada y Bara Bara no
// cobra comisión por ella (0%). Las comisiones del trato (5% / 0% trueque) no cambian.
import type { CardKind } from './types';
import type { LatLng } from './geo';

export type CourierVehicle = 'BIKE' | 'MOTO' | 'ON_FOOT' | 'CAR';
export type CourierStatus = 'ONLINE' | 'BUSY' | 'OFFLINE';
export type DeliveryStatus = 'REQUESTED' | 'ASSIGNED' | 'EN_ROUTE' | 'DELIVERED' | 'CANCELLED';

export const DELIVERY_COMMISSION_RATE = 0;

export const COURIER_VEHICLE_LABEL: Record<CourierVehicle, string> = {
  BIKE: 'Bici',
  MOTO: 'Moto',
  ON_FOOT: 'Diablito / a pie',
  CAR: 'Auto',
};

export const COURIER_STATUS_LABEL: Record<CourierStatus, string> = {
  ONLINE: 'En línea',
  BUSY: 'Ocupado',
  OFFLINE: 'Fuera de servicio',
};

export const DELIVERY_STATUS_LABEL: Record<DeliveryStatus, string> = {
  REQUESTED: 'Solicitado',
  ASSIGNED: 'Asignado',
  EN_ROUTE: 'En camino',
  DELIVERED: 'Entregado',
  CANCELLED: 'Cancelado',
};

/** Pasos que se muestran en la línea de avance (cancelado se muestra aparte). */
export const DELIVERY_STEPS: DeliveryStatus[] = ['REQUESTED', 'ASSIGNED', 'EN_ROUTE', 'DELIVERED'];

/** Radio de trabajo permitido para un repartidor (km). */
export const COURIER_RADIUS_KM = { min: 1, max: 15 } as const;

/** Cada cuánto manda el repartidor su posición mientras va en camino. */
export const TRACK_PING_MIN_MS = 5_000;
export const TRACK_PING_MIN_METERS = 15;

/** `GET /couriers/me`. */
export interface CourierProfile {
  vehicle: CourierVehicle;
  status: CourierStatus;
  /** Centro de la zona, ya encajado en la cuadrícula de privacidad. */
  zoneLat: number;
  zoneLng: number;
  zoneLabel: string | null;
  radiusKm: number;
}

export interface TrackPoint extends LatLng {
  at: string;
}

export interface MeetingPoint extends LatLng {
  /** "Afuera del metro", "Esquina con la tiendita"… nunca un domicilio. */
  label: string;
}

export interface DeliveryPerson {
  id: string;
  displayName: string;
  avatarUrl: string | null;
}

/** Entrega vista por una de sus partes (comprador, vendedor o repartidor asignado). */
export interface DeliveryView {
  id: string;
  dealId: string;
  conversationId: string;
  status: DeliveryStatus;
  /** Tarifa acordada para el repartidor (MXN). */
  fee: number;
  itemTitle: string;
  kind: CardKind;
  /** Quién está viendo: decide qué botones ve. */
  role: 'BUYER' | 'SELLER' | 'COURIER';
  requesterId: string;
  seller: DeliveryPerson;
  buyer: DeliveryPerson;
  courier: (DeliveryPerson & { vehicle: CourierVehicle | null }) | null;
  pickup: MeetingPoint;
  dropoff: MeetingPoint;
  notes: string | null;
  /** Recorrido hecho (solo mientras va en camino; se borra al entregar o cancelar). */
  track: TrackPoint[];
  last: TrackPoint | null;
  distanceKm: number;
  requestedAt: string;
  assignedAt: string | null;
  pickedUpAt: string | null;
  deliveredAt: string | null;
  cancelledAt: string | null;
}

/** Solicitud abierta que ve un repartidor: solo zonas aproximadas hasta que la acepta. */
export interface OpenDeliveryRequest {
  id: string;
  fee: number;
  itemTitle: string;
  kind: CardKind;
  pickupZone: LatLng;
  dropoffZone: LatLng;
  /** Distancia aproximada de la zona del repartidor a la de recogida. */
  fromYouKm: number;
  /** Distancia aproximada del trayecto (recogida → entrega). */
  tripKm: number;
  requestedAt: string;
}

/** Figura del mapa: publicación o servicio en su zona aproximada. */
export interface MapItem {
  id: string;
  kind: CardKind;
  title: string;
  /** "$350", "$120 /día", "A cotizar", "Intercambio". */
  priceLabel: string;
  /** Solo intercambio: lo que busca a cambio. */
  wants: string[];
  neighborhood: string;
  href: string;
  lat: number;
  lng: number;
  image: string | null;
  /** true si la zona viene del centro de la colonia (publicación sin punto propio). */
  approxFromColonia: boolean;
}

/** Repartidor en línea, en el centro aproximado de su zona (nunca su posición en vivo). */
export interface MapCourier {
  id: string;
  vehicle: CourierVehicle;
  firstName: string;
  zoneLabel: string | null;
  radiusKm: number;
  lat: number;
  lng: number;
}

/** `GET /map`. */
export interface MapResponse {
  items: MapItem[];
  couriers: MapCourier[];
  /** true si había más figuras de las que caben y se recortó (acercar el mapa). */
  truncated: boolean;
}

/** Evento de socket `delivery:update`. */
export interface DeliveryUpdateEvent {
  delivery: Omit<DeliveryView, 'role'>;
}

/** Evento de socket `delivery:track`. */
export interface DeliveryTrackEvent {
  deliveryId: string;
  point: TrackPoint;
  distanceKm: number;
}
