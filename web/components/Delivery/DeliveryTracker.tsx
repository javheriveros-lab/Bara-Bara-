'use client';

import {
  COURIER_VEHICLE_LABEL,
  DELIVERY_STATUS_LABEL,
  type DeliveryTrackEvent,
  type DeliveryUpdateEvent,
  type DeliveryView,
  distanceKm,
  formatApproxDistance,
  type LatLng,
  TRACK_PING_MIN_METERS,
  TRACK_PING_MIN_MS,
  type TrackPoint,
} from '@bara/shared';
import type { GeoJSONSource, LngLatBoundsLike, Map as MLMap } from 'maplibre-gl';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState, useTransition } from 'react';
import { buildFigures, COURIER_COLOR } from '@/components/Map/figures';
import { prefersReducedMotion, useMap } from '@/components/Map/useMap';
import { type DeliveryStep, deliveryStepAction, getDeliveryAction, sendTrackPingAction } from '@/lib/delivery-actions';
import { formatMoney } from '@/lib/format';
import { useLiveSocket } from '@/lib/use-live-socket';
import { DeliverySteps } from './DeliverySteps';
import styles from './Delivery.module.css';

const PICKUP_COLOR = '#bb86fc';
const DROPOFF_COLOR = '#5eead4';
/** Aunque no se mueva, cada 20 s manda su posición para que el cliente vea que sigue activo. */
const KEEPALIVE_MS = 20_000;

type Sharing = 'off' | 'starting' | 'on' | 'denied' | 'unsupported';

export function DeliveryTracker({ initial, apiOrigin }: { initial: DeliveryView; apiOrigin: string }) {
  const [d, setD] = useState<DeliveryView>(initial);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string>();
  const [sharing, setSharing] = useState<Sharing>('off');

  // ── En vivo: estado y posición ──
  const onUpdate = useCallback((e: DeliveryUpdateEvent) => {
    if (e.delivery.id !== initial.id) return;
    setD((cur) => ({ ...e.delivery, role: cur.role }));
  }, [initial.id]);
  const onTrack = useCallback((e: DeliveryTrackEvent) => {
    if (e.deliveryId !== initial.id) return;
    setD((cur) =>
      cur.status !== 'EN_ROUTE' || cur.last?.at === e.point.at
        ? cur
        : cur.role === 'COURIER'
          ? // El repartidor ya dibujó su punto al mandarlo: solo se actualiza la distancia oficial.
            { ...cur, distanceKm: e.distanceKm }
          : { ...cur, track: [...cur.track, e.point], last: e.point, distanceKm: e.distanceKm },
    );
  }, [initial.id]);
  const reload = useCallback(() => {
    void getDeliveryAction(initial.id).then((r) => r.ok && setD(r.data));
  }, [initial.id]);
  const live = useLiveSocket(apiOrigin, { 'delivery:update': onUpdate, 'delivery:track': onTrack } as Record<string, (p: never) => void>, reload);

  // ── Mapa ──
  const ref = useRef<HTMLDivElement>(null);
  const { map, failed } = useMap(ref, {
    center: { lat: (d.pickup.lat + d.dropoff.lat) / 2, lng: (d.pickup.lng + d.dropoff.lng) / 2 },
    zoom: 14,
    pitch: 45,
  });
  const fitted = useRef(false);

  useEffect(() => {
    if (!map) return;
    setupTrackLayers(map);
  }, [map]);

  useEffect(() => {
    if (!map?.getSource('trk-done')) return;
    paintTrack(map, d);
    if (!fitted.current) {
      fitted.current = true;
      const pts = [d.pickup, d.dropoff, ...(d.last ? [d.last] : [])];
      const b: LngLatBoundsLike = [
        [Math.min(...pts.map((p) => p.lng)), Math.min(...pts.map((p) => p.lat))],
        [Math.max(...pts.map((p) => p.lng)), Math.max(...pts.map((p) => p.lat))],
      ];
      map.fitBounds(b, { padding: 70, maxZoom: 16.5, duration: 0 });
    }
  }, [map, d]);

  const follow = () => {
    if (map && d.last) map.easeTo({ center: [d.last.lng, d.last.lat], zoom: Math.max(map.getZoom(), 16), duration: prefersReducedMotion() ? 0 : 700 });
  };

  // ── El repartidor comparte su ubicación solo mientras va en camino ──
  const sendingRef = useRef<{ at: number; p: LatLng | null }>({ at: 0, p: null });
  const shareActive = d.role === 'COURIER' && d.status === 'EN_ROUTE';
  useEffect(() => {
    if (!shareActive) {
      setSharing('off');
      return;
    }
    if (!('geolocation' in navigator)) {
      setSharing('unsupported');
      return;
    }
    setSharing('starting');
    let wake: WakeLockSentinel | null = null;
    // Mantener la pantalla encendida: el navegador deja de dar ubicación con la pantalla apagada.
    const lockScreen = () =>
      (navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<WakeLockSentinel> } }).wakeLock
        ?.request('screen')
        .then((w) => (wake = w))
        .catch(() => undefined);
    void lockScreen();
    const onVisible = () => document.visibilityState === 'visible' && void lockScreen();
    document.addEventListener('visibilitychange', onVisible);

    const send = (p: LatLng) => {
      const now = Date.now();
      const last = sendingRef.current;
      const moved = last.p ? distanceKm(last.p, p) * 1000 : Infinity;
      if (now - last.at < TRACK_PING_MIN_MS) return;
      if (moved < TRACK_PING_MIN_METERS && now - last.at < KEEPALIVE_MS) return;
      sendingRef.current = { at: now, p };
      void sendTrackPingAction(d.id, p.lat, p.lng).then((r) => {
        if (!r.ok) setError(r.message);
      });
      // Se ve al instante en su propia pantalla; los demás lo reciben por socket.
      const point: TrackPoint = { lat: p.lat, lng: p.lng, at: new Date(now).toISOString() };
      setD((cur) => (cur.status === 'EN_ROUTE' ? { ...cur, last: point, track: [...cur.track, point] } : cur));
    };
    const watch = navigator.geolocation.watchPosition(
      (pos) => {
        setSharing('on');
        send({ lat: pos.coords.latitude, lng: pos.coords.longitude });
      },
      (err) => setSharing(err.code === err.PERMISSION_DENIED ? 'denied' : 'starting'),
      { enableHighAccuracy: true, maximumAge: 3_000, timeout: 20_000 },
    );
    // Si está quieto (semáforo), el GPS no avisa: se reenvía la última posición cada 20 s.
    const keepalive = setInterval(() => {
      const last = sendingRef.current.p;
      if (last && Date.now() - sendingRef.current.at >= KEEPALIVE_MS) {
        sendingRef.current.at = 0;
        send(last);
      }
    }, 5_000);
    return () => {
      navigator.geolocation.clearWatch(watch);
      clearInterval(keepalive);
      document.removeEventListener('visibilitychange', onVisible);
      void wake?.release().catch(() => undefined);
    };
  }, [shareActive, d.id]);

  // ── Acciones ──
  const act = (step: DeliveryStep, confirmText?: string) => {
    if (confirmText && !window.confirm(confirmText)) return;
    setError(undefined);
    start(async () => {
      const r = await deliveryStepAction(d.id, step);
      if (r.ok) setD(r.data);
      else setError(r.message);
    });
  };

  const remainingKm = d.last ? distanceKm(d.last, d.dropoff) : distanceKm(d.pickup, d.dropoff);
  const active = d.status === 'REQUESTED' || d.status === 'ASSIGNED' || d.status === 'EN_ROUTE';
  const who = d.role === 'COURIER' ? 'Repartes' : d.role === 'SELLER' ? 'Envías' : 'Recibes';

  return (
    <div className={styles.tracker}>
      <div className={styles.trackerMap}>
        <div ref={ref} className={styles.mapCanvas} />
        {failed && <p className={styles.mapFailed}>El mapa no cargó. El avance se sigue actualizando abajo.</p>}
        {d.status === 'EN_ROUTE' && (
          <div className={styles.liveBadge} role="status" aria-live="polite">
            <span className={styles.liveDot} aria-hidden data-on={live === 'online'} />
            {live === 'online' ? 'En vivo' : 'Reconectando…'}
            {d.last ? ` · faltan ${formatApproxDistance(remainingKm).replace('a unos ', '')}` : ' · esperando la primera ubicación'}
          </div>
        )}
        {d.last && d.status === 'EN_ROUTE' && (
          <button type="button" className={styles.followButton} onClick={follow}>
            Seguir al repartidor
          </button>
        )}
      </div>

      <section className={styles.panel} aria-labelledby="entrega-titulo">
        <p className={styles.kicker}>
          {who} · {formatMoney(d.fee)} para el repartidor · 0% comisión
        </p>
        <h1 className={styles.panelTitle} id="entrega-titulo">
          {d.itemTitle}
        </h1>
        <DeliverySteps status={d.status} />

        <dl className={styles.facts}>
          <div>
            <dt>
              <span className={styles.pin} style={{ background: PICKUP_COLOR }} aria-hidden /> Recogida
            </dt>
            <dd>{d.pickup.label}</dd>
          </div>
          <div>
            <dt>
              <span className={styles.pin} style={{ background: DROPOFF_COLOR }} aria-hidden /> Entrega
            </dt>
            <dd>{d.dropoff.label}</dd>
          </div>
          <div>
            <dt>
              <span className={styles.pin} style={{ background: COURIER_COLOR }} aria-hidden /> Repartidor
            </dt>
            <dd>
              {d.courier
                ? `${d.courier.displayName}${d.courier.vehicle ? ` · ${COURIER_VEHICLE_LABEL[d.courier.vehicle]}` : ''}`
                : 'Buscando repartidor cercano…'}
            </dd>
          </div>
          {(d.status === 'EN_ROUTE' || d.status === 'DELIVERED') && (
            <div>
              <dt>Recorrido</dt>
              <dd>{d.distanceKm.toFixed(1)} km</dd>
            </div>
          )}
          {d.notes && (
            <div>
              <dt>Notas</dt>
              <dd>{d.notes}</dd>
            </div>
          )}
        </dl>

        {d.role === 'COURIER' && d.status === 'EN_ROUTE' && <SharingNote sharing={sharing} buyer={d.buyer.displayName} />}

        <div className={styles.row}>
          {d.role === 'COURIER' && d.status === 'ASSIGNED' && (
            <>
              <button type="button" className={styles.primary} onClick={() => act('pickup')} disabled={pending}>
                Ya lo recogí: iniciar recorrido
              </button>
              <button type="button" className={styles.ghost} onClick={() => act('release', '¿Soltar la entrega? Otro repartidor podrá tomarla.')} disabled={pending}>
                Soltar entrega
              </button>
            </>
          )}
          {d.status === 'EN_ROUTE' && (d.role === 'COURIER' || d.role === 'BUYER') && (
            <button type="button" className={styles.primary} onClick={() => act('deliver', d.role === 'BUYER' ? '¿Ya lo recibiste?' : '¿Confirmas que ya lo entregaste?')} disabled={pending}>
              {d.role === 'BUYER' ? 'Ya lo recibí' : 'Marcar como entregado'}
            </button>
          )}
          {active && !(d.role === 'COURIER' && d.status === 'ASSIGNED') && (
            <button type="button" className={styles.ghost} onClick={() => act('cancel', '¿Cancelar la entrega? El rastreo se detiene.')} disabled={pending}>
              Cancelar entrega
            </button>
          )}
          {d.role !== 'COURIER' && (
            <Link href={`/mensajes/${d.conversationId}`} className={styles.ghost}>
              Ir al chat
            </Link>
          )}
          {d.role === 'COURIER' && (
            <Link href="/repartidor" className={styles.ghost}>
              Panel de repartidor
            </Link>
          )}
        </div>
        {error && (
          <p className={styles.error} role="alert">
            {error}
          </p>
        )}
        {d.status === 'DELIVERED' && (
          <p className={styles.done}>
            Entregado ✓ Paguen {formatMoney(d.fee)} directo al repartidor. El recorrido ya se borró; solo queda la distancia.
          </p>
        )}
        <p className={styles.privacy}>
          La ubicación del repartidor solo se comparte mientras va en camino y solo la ven {d.role === 'COURIER' ? 'quien envía y quien recibe' : 'ustedes dos'}. Al entregar o cancelar, el rastreo se detiene y se borra.
        </p>
        <p className={styles.muted} aria-live="polite">
          Estado: {DELIVERY_STATUS_LABEL[d.status]}
          {live === 'offline' ? ' · sin conexión en vivo, reintentando' : ''}
          {live === 'expired' ? ' · tu sesión expiró, vuelve a entrar' : ''}
        </p>
      </section>
    </div>
  );
}

function SharingNote({ sharing, buyer }: { sharing: Sharing; buyer: string }) {
  const text: Record<Sharing, string> = {
    off: '',
    starting: 'Activando tu ubicación…',
    on: `Compartiendo tu ubicación con ${buyer} y quien envía mientras vas en camino. Deja esta pantalla abierta.`,
    denied: 'Tu navegador bloqueó la ubicación. Permítela para este sitio para que vean tu avance.',
    unsupported: 'Este navegador no puede compartir ubicación. Avisa por el chat cuando entregues.',
  };
  return (
    <p className={styles.sharing} data-state={sharing} role="status">
      {text[sharing]}
    </p>
  );
}

// ───────────── Capas del rastreo ─────────────

const EMPTY = { type: 'FeatureCollection' as const, features: [] };

function setupTrackLayers(map: MLMap) {
  if (map.getSource('trk-done')) return;
  for (const id of ['trk-done', 'trk-left', 'trk-pts', 'trk-courier']) map.addSource(id, { type: 'geojson', data: EMPTY });
  // Trayecto restante (línea recta punteada hacia la entrega).
  map.addLayer({
    id: 'trk-left',
    type: 'line',
    source: 'trk-left',
    layout: { 'line-cap': 'round' },
    paint: { 'line-color': '#ffffff', 'line-opacity': 0.55, 'line-width': 2.5, 'line-dasharray': [1, 2] },
  });
  // Estela recorrida: brillo + línea sólida.
  map.addLayer({
    id: 'trk-done-glow',
    type: 'line',
    source: 'trk-done',
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': COURIER_COLOR, 'line-width': 12, 'line-blur': 8, 'line-opacity': 0.55 },
  });
  map.addLayer({
    id: 'trk-done',
    type: 'line',
    source: 'trk-done',
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': '#ff6b8a', 'line-width': 4 },
  });
  map.addLayer({
    id: 'trk-pts-glow',
    type: 'circle',
    source: 'trk-pts',
    paint: { 'circle-color': ['get', 'color'], 'circle-radius': 20, 'circle-blur': 1, 'circle-opacity': 0.55 },
  });
  map.addLayer({
    id: 'trk-pts',
    type: 'circle',
    source: 'trk-pts',
    paint: { 'circle-color': ['get', 'color'], 'circle-radius': 8, 'circle-stroke-color': '#fff', 'circle-stroke-width': 2 },
  });
  // Repartidor: la misma figura 3D del mapa de la colonia.
  map.addLayer({
    id: 'trk-courier',
    type: 'fill-extrusion',
    source: 'trk-courier',
    paint: {
      'fill-extrusion-color': ['get', 'color'],
      'fill-extrusion-height': ['get', 'top'],
      'fill-extrusion-base': ['get', 'base'],
      'fill-extrusion-opacity': 0.95,
    },
  });
}

function paintTrack(map: MLMap, d: DeliveryView) {
  const set = (id: string, data: unknown) => (map.getSource(id) as GeoJSONSource | undefined)?.setData(data as never);
  const line = (coords: [number, number][]) => ({ type: 'Feature', geometry: { type: 'LineString', coordinates: coords }, properties: {} });
  const point = (p: LatLng, color: string) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [p.lng, p.lat] }, properties: { color } });

  const enRoute = d.status === 'EN_ROUTE';
  const done: [number, number][] = enRoute ? d.track.map((p) => [p.lng, p.lat]) : [];
  set('trk-done', { type: 'FeatureCollection', features: done.length > 1 ? [line(done)] : [] });
  set('trk-left', {
    type: 'FeatureCollection',
    features:
      d.status === 'DELIVERED' || d.status === 'CANCELLED'
        ? []
        : [line(enRoute && d.last ? [[d.last.lng, d.last.lat], [d.dropoff.lng, d.dropoff.lat]] : [[d.pickup.lng, d.pickup.lat], [d.dropoff.lng, d.dropoff.lat]])],
  });
  set('trk-pts', { type: 'FeatureCollection', features: [point(d.pickup, PICKUP_COLOR), point(d.dropoff, DROPOFF_COLOR)] });
  set('trk-courier', enRoute && d.last ? buildFigures([{ fid: 'c', ftype: 'courier', kind: 'COURIER', lat: d.last.lat, lng: d.last.lng }], null) : EMPTY);
}
