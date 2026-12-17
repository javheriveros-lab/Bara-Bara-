'use client';

import type { Map as MLMap } from 'maplibre-gl';
import { type RefObject, useEffect, useState } from 'react';
import 'maplibre-gl/dist/maplibre-gl.css';

/** Mapa oscuro gratuito (OpenFreeMap, sin llave). Solo pide mosaicos: nunca recibe datos del vecino. */
export const MAP_STYLE = 'https://tiles.openfreemap.org/styles/dark';
/** Centro por defecto: Ciudad de México. */
export const CDMX = { lat: 19.4136, lng: -99.1452 } as const;

export const prefersReducedMotion = () =>
  typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

interface Options {
  center?: { lat: number; lng: number };
  zoom?: number;
  pitch?: number;
  bearing?: number;
  /** Mapa estático (vista previa): sin arrastrar ni girar. */
  interactive?: boolean;
}

/**
 * Crea un mapa MapLibre en el contenedor. La librería se importa al montar (no pesa en el
 * resto del sitio) y el mapa solo redibuja cuando algo cambia. `failed` = sin WebGL o sin red.
 */
export function useMap(ref: RefObject<HTMLDivElement | null>, { center = CDMX, zoom = 13.4, pitch = 0, bearing = 0, interactive = true }: Options = {}) {
  const [map, setMap] = useState<MLMap | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let disposed = false;
    let instance: MLMap | null = null;
    void import('maplibre-gl')
      .then(({ default: maplibregl }) => {
        if (disposed || !ref.current) return;
        try {
          instance = new maplibregl.Map({
            container: ref.current,
            style: MAP_STYLE,
            center: [center.lng, center.lat],
            zoom,
            pitch,
            bearing,
            maxPitch: 65,
            interactive,
            attributionControl: { compact: true },
            // Celulares modestos: no más de 2x de densidad de píxeles.
            pixelRatio: Math.min(window.devicePixelRatio || 1, 2),
            fadeDuration: 0,
          });
        } catch {
          setFailed(true);
          return;
        }
        if (interactive) {
          instance.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'bottom-right');
        }
        instance.on('error', (e) => {
          // Un mosaico que no carga no rompe el mapa; solo un fallo del estilo lo deja inservible.
          if (!instance?.isStyleLoaded() && /style/i.test(String(e.error?.message ?? ''))) setFailed(true);
        });
        instance.once('load', () => {
          if (!disposed && instance) {
            tintStyle(instance);
            setMap(instance);
          }
        });
      })
      .catch(() => setFailed(true));
    return () => {
      disposed = true;
      instance?.remove();
      setMap(null);
    };
    // El mapa se crea una vez; centro y zoom iniciales no deben recrearlo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return { map, failed };
}

/** Fondo obsidiana con un toque violeta para que el mapa se sienta parte de Bara Bara. */
function tintStyle(map: MLMap) {
  for (const layer of map.getStyle().layers ?? []) {
    if (layer.type === 'background') map.setPaintProperty(layer.id, 'background-color', '#0b0618');
    if (layer.type === 'fill' && /water/i.test(layer.id)) map.setPaintProperty(layer.id, 'fill-color', '#120a2e');
  }
}
