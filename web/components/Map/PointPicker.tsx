'use client';

import { type LatLng, PRIVACY_GRID_DEG, snapToGrid } from '@bara/shared';
import type { GeoJSONSource } from 'maplibre-gl';
import { useEffect, useId, useRef, useState } from 'react';
import styles from './PointPicker.module.css';
import { CDMX, prefersReducedMotion, useMap } from './useMap';

interface PointPickerProps {
  label: string;
  hint?: string;
  /**
   * zone: zona aproximada (se muestra ya encajada a ~330 m, como se guardará).
   * meeting: punto de encuentro exacto (solo lo ven las partes de la entrega).
   */
  mode: 'zone' | 'meeting';
  value: LatLng | null;
  onChange: (p: LatLng | null) => void;
  /** Para formularios sin JS de envío: nombres de los campos ocultos. */
  names?: { lat: string; lng: string };
  /** Otros puntos de referencia (p. ej. la recogida al elegir la entrega). */
  reference?: LatLng | null;
  color?: string;
  error?: string;
}

const snap = (p: LatLng): LatLng => ({ lat: snapToGrid(p.lat), lng: snapToGrid(p.lng) });

/** Cuadro de la celda de privacidad (~330 m) que contiene el punto. */
function cell(p: LatLng) {
  const half = PRIVACY_GRID_DEG / 2;
  const c = snap(p);
  const ring: [number, number][] = [
    [c.lng - half, c.lat - half],
    [c.lng + half, c.lat - half],
    [c.lng + half, c.lat + half],
    [c.lng - half, c.lat + half],
    [c.lng - half, c.lat - half],
  ];
  return { type: 'Feature' as const, geometry: { type: 'Polygon' as const, coordinates: [ring] }, properties: {} };
}

export function PointPicker({ label, hint, mode, value, onChange, names, reference, color = '#bb86fc', error }: PointPickerProps) {
  const id = useId();
  const ref = useRef<HTMLDivElement>(null);
  const start = value ?? reference ?? CDMX;
  const { map, failed } = useMap(ref, { center: start, zoom: value ? 15 : 13.5 });
  const [locating, setLocating] = useState(false);
  const [geoError, setGeoError] = useState<string | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const shown = value ? (mode === 'zone' ? snap(value) : value) : null;

  useEffect(() => {
    if (!map) return;
    map.addSource('pick-area', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    map.addSource('pick-pts', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    map.addLayer({ id: 'pick-area', type: 'fill', source: 'pick-area', paint: { 'fill-color': color, 'fill-opacity': 0.18 } });
    map.addLayer({ id: 'pick-area-line', type: 'line', source: 'pick-area', paint: { 'line-color': color, 'line-width': 1.5, 'line-dasharray': [2, 2] } });
    map.addLayer({
      id: 'pick-glow',
      type: 'circle',
      source: 'pick-pts',
      paint: { 'circle-color': ['get', 'color'], 'circle-radius': 18, 'circle-blur': 1, 'circle-opacity': 0.6 },
    });
    map.addLayer({
      id: 'pick-dot',
      type: 'circle',
      source: 'pick-pts',
      paint: { 'circle-color': ['get', 'color'], 'circle-radius': 7, 'circle-stroke-color': '#fff', 'circle-stroke-width': 2 },
    });
    const onClick = (e: { lngLat: { lng: number; lat: number } }) => onChangeRef.current({ lat: e.lngLat.lat, lng: e.lngLat.lng });
    map.on('click', onClick);
    return () => {
      map.off('click', onClick);
    };
  }, [map, color]);

  useEffect(() => {
    if (!map?.getSource('pick-pts')) return;
    const pts = [
      ...(reference ? [{ p: reference, c: '#9ca3af' }] : []),
      ...(shown ? [{ p: shown, c: color }] : []),
    ];
    (map.getSource('pick-pts') as GeoJSONSource).setData({
      type: 'FeatureCollection',
      features: pts.map(({ p, c }) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [p.lng, p.lat] }, properties: { color: c } })),
    });
    (map.getSource('pick-area') as GeoJSONSource).setData({
      type: 'FeatureCollection',
      features: shown && mode === 'zone' ? [cell(shown)] : [],
    });
  }, [map, shown?.lat, shown?.lng, reference?.lat, reference?.lng, mode, color]); // eslint-disable-line react-hooks/exhaustive-deps

  const useMine = () => {
    if (!('geolocation' in navigator)) return setGeoError('Tu navegador no comparte ubicación.');
    setLocating(true);
    setGeoError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const p = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        onChange(p);
        map?.flyTo({ center: [p.lng, p.lat], zoom: 15.5, duration: prefersReducedMotion() ? 0 : 900 });
        setLocating(false);
      },
      () => {
        setGeoError('No pudimos obtener tu ubicación. Toca el mapa para elegirla.');
        setLocating(false);
      },
      { enableHighAccuracy: mode === 'meeting', timeout: 10_000, maximumAge: 60_000 },
    );
  };

  const useCenter = () => {
    if (!map) return;
    const c = map.getCenter();
    onChange({ lat: c.lat, lng: c.lng });
  };

  return (
    <fieldset className={styles.picker} aria-describedby={`${id}-hint`}>
      <legend className={styles.label}>{label}</legend>
      {hint && (
        <p className={styles.hint} id={`${id}-hint`}>
          {hint}
        </p>
      )}
      <div className={styles.mapWrap}>
        <div ref={ref} className={styles.map} />
        <span className={styles.crosshair} aria-hidden />
        {failed && <p className={styles.failed}>El mapa no cargó. Usa «Mi ubicación».</p>}
      </div>
      <div className={styles.row}>
        <button type="button" className={styles.button} onClick={useMine} disabled={locating}>
          {locating ? 'Ubicando…' : 'Mi ubicación'}
        </button>
        <button type="button" className={styles.button} onClick={useCenter} disabled={!map}>
          Usar el centro del mapa
        </button>
        {value && (
          <button type="button" className={styles.clear} onClick={() => onChange(null)}>
            Quitar
          </button>
        )}
      </div>
      <p className={styles.state} role="status" aria-live="polite">
        {geoError ??
          (shown
            ? mode === 'zone'
              ? 'Zona elegida: se mostrará este cuadro de unos 300 m, no el punto exacto.'
              : 'Punto de encuentro elegido.'
            : 'Toca el mapa o mueve el mapa y usa el centro.')}
      </p>
      {error && <p className={styles.error}>{error}</p>}
      {names && (
        <>
          <input type="hidden" name={names.lat} value={shown ? String(shown.lat) : ''} />
          <input type="hidden" name={names.lng} value={shown ? String(shown.lng) : ''} />
        </>
      )}
    </fieldset>
  );
}
