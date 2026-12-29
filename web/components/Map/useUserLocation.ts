'use client';

import type { LatLng } from '@bara/shared';
import { distanceKm } from '@bara/shared';
import type { GeoJSONSource, Map as MLMap, Marker } from 'maplibre-gl';
import { useCallback, useEffect, useRef, useState } from 'react';
import { type Box, buildUserMarker, placeUserMarker } from './userMarker';

export interface UserPosition extends LatLng {
  /** Radio de error del GPS en metros (lo da el navegador). */
  accuracy: number;
}

/** El círculo de precisión no pasa de aquí: con mala señal taparía todo el mapa. */
export const MAX_ACCURACY_M = 250;
/** Movimientos menores son ruido del GPS: no se redibuja. */
const MIN_MOVE_M = 4;
const AREA = 'me-area';
const EMPTY = { type: 'FeatureCollection' as const, features: [] };

const toPosition = ({ coords }: GeolocationPosition): UserPosition => ({
  lat: coords.latitude,
  lng: coords.longitude,
  accuracy: coords.accuracy,
});

interface Options {
  /** Sigue tu posición mientras el mapa está abierto (después de pulsar el botón). */
  follow?: boolean;
  highAccuracy?: boolean;
  /** Capa bajo la cual se dibuja el círculo de precisión. */
  below?: string;
  /** Lo que el pin no debe tapar (px dentro del mapa). */
  obstacles?: (map: MLMap) => Box[];
  /** Posición pedida con el botón (no en cada actualización). */
  onLocated?: (p: UserPosition) => void;
}

/**
 * "Mi ubicación": pide la posición, la dibuja con un marcador propio y la mantiene al día.
 * Privacidad: la posición solo vive en la memoria de esta pestaña; este hook nunca la envía ni la guarda.
 */
export function useUserLocation(map: MLMap | null, { follow = false, highAccuracy = false, below, obstacles, onLocated }: Options = {}) {
  const [me, setMe] = useState<UserPosition | null>(null);
  const [locating, setLocating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const markerRef = useRef<Marker | null>(null);
  const onLocatedRef = useRef(onLocated);
  onLocatedRef.current = onLocated;
  const obstaclesRef = useRef(obstacles);
  obstaclesRef.current = obstacles;
  const located = me !== null;

  const update = useCallback(
    (next: UserPosition) =>
      setMe((cur) =>
        cur && distanceKm(cur, next) * 1000 < MIN_MOVE_M && Math.abs(cur.accuracy - next.accuracy) < MIN_MOVE_M ? cur : next,
      ),
    [],
  );

  const locate = useCallback(() => {
    if (!('geolocation' in navigator)) return setError('Tu navegador no comparte ubicación.');
    setLocating(true);
    setError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const p = toPosition(pos);
        update(p);
        setLocating(false);
        onLocatedRef.current?.(p);
      },
      (e) => {
        setLocating(false);
        setError(
          e.code === e.PERMISSION_DENIED
            ? 'No tenemos permiso para ver tu ubicación. Actívalo en tu navegador o mueve el mapa a mano.'
            : 'No pudimos obtener tu ubicación. Intenta de nuevo o mueve el mapa a mano.',
        );
      },
      { enableHighAccuracy: highAccuracy, timeout: 10_000, maximumAge: 10_000 },
    );
  }, [highAccuracy, update]);

  // Seguimiento: solo después de ubicarte y con la pestaña visible (el GPS gasta batería).
  useEffect(() => {
    if (!follow || !located) return;
    let watch: number | undefined;
    const stop = () => {
      if (watch !== undefined) navigator.geolocation.clearWatch(watch);
      watch = undefined;
    };
    const sync = () => {
      if (document.hidden) return stop();
      // Un fallo pasajero deja el último punto; el botón es quien avisa de errores.
      watch ??= navigator.geolocation.watchPosition((pos) => update(toPosition(pos)), () => {}, {
        enableHighAccuracy: true,
        maximumAge: 5_000,
      });
    };
    sync();
    document.addEventListener('visibilitychange', sync);
    return () => {
      document.removeEventListener('visibilitychange', sync);
      stop();
    };
  }, [follow, located, update]);

  // Un solo marcador por mapa: se crea la primera vez y luego solo se mueve.
  const meRef = useRef(me);
  meRef.current = me;
  useEffect(() => {
    if (!map || !located) return;
    let disposed = false;
    let cleanup: (() => void) | undefined;
    void import('maplibre-gl').then(({ default: maplibregl }) => {
      const at = meRef.current;
      if (disposed || !at) return;
      const root = buildUserMarker();
      const marker = new maplibregl.Marker({ element: root, anchor: 'center' }).setLngLat([at.lng, at.lat]).addTo(map);
      // Marker pone la etiqueta genérica "Map marker": se reemplaza después de agregarlo.
      root.setAttribute('role', 'img');
      root.setAttribute('aria-label', 'Mi ubicación');
      markerRef.current = marker;

      // Al terminar cada movimiento, carga o selección se revisa si el pin tapa algún ícono.
      const place = () => placeUserMarker(map, root, map.project(marker.getLngLat()), obstaclesRef.current?.(map) ?? []);
      map.on('idle', place);
      map.on('moveend', place);
      place();
      cleanup = () => {
        map.off('idle', place);
        map.off('moveend', place);
        marker.remove();
        markerRef.current = null;
      };
    });
    return () => {
      disposed = true;
      cleanup?.();
    };
  }, [map, located]);

  useEffect(() => {
    if (!map || !me) return;
    markerRef.current?.setLngLat([me.lng, me.lat]);
    if (!map.getSource(AREA)) {
      const before = below && map.getLayer(below) ? below : undefined;
      map.addSource(AREA, { type: 'geojson', data: EMPTY });
      map.addLayer({ id: AREA, type: 'fill', source: AREA, paint: { 'fill-color': '#ffffff', 'fill-opacity': 0.08 } }, before);
      map.addLayer(
        { id: `${AREA}-line`, type: 'line', source: AREA, paint: { 'line-color': '#bb86fc', 'line-width': 1.5, 'line-opacity': 0.6 } },
        before,
      );
    }
    (map.getSource(AREA) as GeoJSONSource).setData(accuracyCircle(me));
  }, [map, me, below]);

  return { me, locating, error, locate };
}

/** Círculo en metros reales (se ve en perspectiva con el mapa inclinado), con tope de tamaño. */
function accuracyCircle({ lat, lng, accuracy }: UserPosition) {
  const r = Math.min(accuracy, MAX_ACCURACY_M);
  const dLat = r / 111_320;
  const dLng = dLat / Math.cos((lat * Math.PI) / 180);
  const ring = Array.from({ length: 65 }, (_, i): [number, number] => {
    const a = ((i % 64) / 64) * 2 * Math.PI;
    return [lng + dLng * Math.cos(a), lat + dLat * Math.sin(a)];
  });
  return { type: 'Feature' as const, geometry: { type: 'Polygon' as const, coordinates: [ring] }, properties: {} };
}
