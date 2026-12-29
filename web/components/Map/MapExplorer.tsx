'use client';

import {
  CARD_KIND_LABEL,
  COURIER_VEHICLE_LABEL,
  type CardKind,
  distanceKm,
  formatApproxDistance,
  type LatLng,
  type MapCourier,
  type MapItem,
  PRIVACY_GRID_DEG,
} from '@bara/shared';
import type { GeoJSONSource, Map as MLMap, MapGeoJSONFeature } from 'maplibre-gl';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { startConversationAction } from '../../lib/chat-actions';
import { loadMapAction } from '../../lib/map-actions';
import { buildFigures, buildPoints, figureInputs, KIND_COLOR, BARTER_WANTS_COLOR, COURIER_COLOR } from './figures';
import styles from './Map.module.css';
import { prefersReducedMotion, useMap } from './useMap';
import { MAX_ACCURACY_M, type UserPosition, useUserLocation } from './useUserLocation';

type Filter = 'SALE_RENT' | 'SERVICE' | 'BARTER' | 'COURIER';

const FILTERS: { id: Filter; label: string; color: string }[] = [
  { id: 'SALE_RENT', label: 'Venta y renta', color: KIND_COLOR.SALE },
  { id: 'SERVICE', label: 'Chamba de barrio', color: KIND_COLOR.SERVICE },
  { id: 'BARTER', label: 'Intercambio', color: KIND_COLOR.BARTER },
  { id: 'COURIER', label: 'Repartidores', color: COURIER_COLOR },
];

/** Debajo de este zoom se muestran grupos en vez de figuras 3D (rendimiento y legibilidad). */
const FIGURE_MIN_ZOOM = 12.5;

/**
 * Área que se pide a la API, redondeada hacia afuera a la cuadrícula de privacidad (~330 m).
 * Al centrar el mapa en ti, la caja exacta delataría tu posición; así solo se sabe la zona.
 */
const outward = (deg: number, round: (n: number) => number) => round(deg / PRIVACY_GRID_DEG) * PRIVACY_GRID_DEG;

type Selected = { type: 'item'; item: MapItem } | { type: 'courier'; courier: MapCourier } | null;
type LoadState = 'loading' | 'ready' | 'offline';

export function MapExplorer({ signedIn, initialView }: { signedIn: boolean; initialView?: { lat: number; lng: number; zoom: number } | null }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const { map, failed } = useMap(containerRef, {
    pitch: 58,
    bearing: -18,
    zoom: initialView?.zoom ?? 14,
    ...(initialView && { center: { lat: initialView.lat, lng: initialView.lng } }),
  });

  const [filters, setFilters] = useState<Set<Filter>>(() => new Set(FILTERS.map((f) => f.id)));
  const [items, setItems] = useState<MapItem[]>([]);
  const [couriers, setCouriers] = useState<MapCourier[]>([]);
  const [truncated, setTruncated] = useState(false);
  const [load, setLoad] = useState<LoadState>('loading');
  const [selected, setSelected] = useState<Selected>(null);
  const [listOpen, setListOpen] = useState(false);
  const [zoomedOut, setZoomedOut] = useState(false);

  const selectedId = selected ? (selected.type === 'item' ? selected.item.id : selected.courier.id) : null;
  const inputs = useMemo(() => figureInputs(items, couriers), [items, couriers]);

  // ── Datos del área visible (se pide al terminar de mover el mapa) ──
  const requestRef = useRef(0);
  const filtersRef = useRef(filters);
  filtersRef.current = filters;

  const refresh = useCallback(async (m: MLMap) => {
    const b = m.getBounds();
    const f = filtersRef.current;
    const kinds: CardKind[] = [
      ...(f.has('SALE_RENT') ? (['SALE', 'RENT'] as const) : []),
      ...(f.has('SERVICE') ? (['SERVICE'] as const) : []),
      ...(f.has('BARTER') ? (['BARTER'] as const) : []),
    ];
    const id = ++requestRef.current;
    setLoad('loading');
    const res = await loadMapAction(
      {
        w: outward(b.getWest(), Math.floor),
        s: outward(b.getSouth(), Math.floor),
        e: outward(b.getEast(), Math.ceil),
        n: outward(b.getNorth(), Math.ceil),
      },
      kinds,
      f.has('COURIER'),
    );
    if (id !== requestRef.current) return; // llegó una respuesta más nueva
    if (!res) return setLoad('offline');
    setItems(res.items);
    setCouriers(res.couriers);
    setTruncated(res.truncated);
    setLoad('ready');
  }, []);

  // Capas una sola vez, al tener el mapa listo.
  useEffect(() => {
    if (!map) return;
    setupLayers(map);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onMove = () => {
      clearTimeout(timer);
      timer = setTimeout(() => void refresh(map), 300);
      setZoomedOut(map.getZoom() < FIGURE_MIN_ZOOM);
    };
    map.on('moveend', onMove);
    onMove();
    return () => {
      clearTimeout(timer);
      map.off('moveend', onMove);
    };
  }, [map, refresh]);

  // Las figuras emergen del piso la primera vez y al cambiar filtros (no en cada arrastre).
  const riseRef = useRef(true);

  // Cambio de filtros: se vuelve a pedir y las figuras emergen otra vez.
  const firstFilters = useRef(true);
  useEffect(() => {
    if (!map) return;
    if (firstFilters.current) {
      firstFilters.current = false;
      return;
    }
    riseRef.current = true;
    void refresh(map);
  }, [filters, map, refresh]);

  // Pintar figuras. Emergen del piso la primera vez y al cambiar filtros (no en cada arrastre).
  useEffect(() => {
    if (!map) return;
    (map.getSource('fig-poly') as GeoJSONSource | undefined)?.setData(buildFigures(inputs, selectedId));
    (map.getSource('fig-pts') as GeoJSONSource | undefined)?.setData(buildPoints(inputs));
    if (riseRef.current && inputs.length) {
      riseRef.current = false;
      return rise(map);
    }
  }, [map, inputs, selectedId]);

  // Clic o toque en una figura (o en su brillo, que da una zona de toque más grande).
  useEffect(() => {
    if (!map) return;
    const pick = (features: MapGeoJSONFeature[]) => {
      const f = features[0];
      if (!f) return false;
      const fid = String(f.properties?.fid ?? '');
      if (f.properties?.ftype === 'courier') {
        const c = couriers.find((x) => x.id === fid);
        if (c) setSelected({ type: 'courier', courier: c });
      } else {
        const it = items.find((x) => x.id === fid);
        if (it) setSelected({ type: 'item', item: it });
      }
      return true;
    };
    const onClick = (e: { point: { x: number; y: number }; lngLat: { lng: number; lat: number } }) => {
      const pad = 14;
      const box: [[number, number], [number, number]] = [
        [e.point.x - pad, e.point.y - pad],
        [e.point.x + pad, e.point.y + pad],
      ];
      const clusters = map.queryRenderedFeatures(box, { layers: ['fig-cluster'] });
      if (clusters.length) {
        const [lng, lat] = (clusters[0].geometry as GeoJSON.Point).coordinates;
        map.easeTo({ center: [lng, lat], zoom: Math.max(map.getZoom() + 2, FIGURE_MIN_ZOOM + 0.5), duration: prefersReducedMotion() ? 0 : 600 });
        return;
      }
      if (!pick(map.queryRenderedFeatures(box, { layers: ['fig-3d', 'fig-glow', 'fig-dot'] }))) setSelected(null);
    };
    const enter = () => (map.getCanvas().style.cursor = 'pointer');
    const leave = () => (map.getCanvas().style.cursor = '');
    map.on('click', onClick);
    for (const layer of ['fig-3d', 'fig-glow', 'fig-dot', 'fig-cluster']) {
      map.on('mouseenter', layer, enter);
      map.on('mouseleave', layer, leave);
    }
    return () => {
      map.off('click', onClick);
      for (const layer of ['fig-3d', 'fig-glow', 'fig-dot', 'fig-cluster']) {
        map.off('mouseenter', layer, enter);
        map.off('mouseleave', layer, leave);
      }
    };
  }, [map, items, couriers]);

  // Si la figura elegida sale del área (otro filtro), se cierra la tarjeta.
  useEffect(() => {
    if (selectedId && !inputs.some((i) => i.fid === selectedId)) setSelected(null);
  }, [inputs, selectedId]);

  const toggle = (id: Filter) =>
    setFilters((cur) => {
      const next = new Set(cur);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  /** Tu ubicación solo vive en esta pestaña: centra el mapa, dibuja tu punto y calcula distancias. */
  const flyToMe = (p: UserPosition) =>
    map?.flyTo({ center: [p.lng, p.lat], zoom: Math.max(map.getZoom(), 15), duration: prefersReducedMotion() ? 0 : 1200 });
  const { me, locating, error: geoError, locate } = useUserLocation(map, { follow: true, below: 'fig-cluster', onLocated: flyToMe });
  const geoNote =
    geoError ??
    (me && me.accuracy > MAX_ACCURACY_M
      ? `Tu señal es débil: el punto puede variar ${me.accuracy < 1000 ? `unos ${Math.round(me.accuracy / 50) * 50} m` : `cerca de ${(me.accuracy / 1000).toFixed(1)} km`}.`
      : null);

  const focus = (lat: number, lng: number) =>
    map?.flyTo({ center: [lng, lat], zoom: Math.max(map.getZoom(), 15.5), duration: prefersReducedMotion() ? 0 : 900 });

  const total = items.length + couriers.length;
  const status =
    load === 'offline'
      ? 'No pudimos cargar el mapa de la colonia. Revisa tu conexión.'
      : load === 'loading'
        ? 'Buscando en esta zona…'
        : total === 0
          ? 'No hay nada publicado en esta zona. Aleja el mapa o cambia los filtros.'
          : `${items.length} ${items.length === 1 ? 'publicación' : 'publicaciones'}${couriers.length ? ` · ${couriers.length} ${couriers.length === 1 ? 'repartidor' : 'repartidores'}` : ''}${truncated ? ' · acerca el mapa para ver todo' : ''}`;

  return (
    <section className={styles.explorer} aria-label="Mapa de la colonia">
      <div className={styles.toolbar}>
        <div className={styles.filters} role="group" aria-label="Qué mostrar">
          {FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              className={styles.filter}
              aria-pressed={filters.has(f.id)}
              onClick={() => toggle(f.id)}
              style={{ '--chip': f.color } as React.CSSProperties}
            >
              <span className={styles.swatch} aria-hidden />
              {f.label}
            </button>
          ))}
        </div>
        <div className={styles.tools}>
          <button type="button" className={styles.tool} onClick={locate} disabled={locating || !map}>
            {locating ? 'Ubicando…' : 'Mi ubicación'}
          </button>
          <button type="button" className={styles.tool} aria-expanded={listOpen} onClick={() => setListOpen((v) => !v)}>
            {listOpen ? 'Ocultar lista' : 'Ver como lista'}
          </button>
        </div>
      </div>

      <p className={styles.geoNote} role="status">
        {geoNote}
      </p>

      <div className={styles.stage}>
        <div ref={containerRef} className={styles.canvas} aria-hidden={failed} />

        {failed && (
          <div className={styles.fallback} role="status">
            <p className={styles.fallbackTitle}>Tu navegador no pudo mostrar el mapa 3D.</p>
            <p>Abajo tienes la lista de lo publicado; también puedes buscar por colonia.</p>
            <Link href="/buscar" className={styles.secondary}>
              Buscar por colonia
            </Link>
          </div>
        )}

        <p className={styles.status} role="status" aria-live="polite" data-state={load}>
          {zoomedOut && total > 0 ? 'Acerca el mapa para ver las figuras 3D · ' : ''}
          {status}
        </p>

        <Legend />

        {selected && (
          <InfoCard
            selected={selected}
            me={me}
            signedIn={signedIn}
            onClose={() => setSelected(null)}
          />
        )}
      </div>

      {(listOpen || failed) && (
        <div className={styles.list}>
          <h2 className={styles.listTitle}>En esta zona</h2>
          {total === 0 ? (
            <p className={styles.muted}>{status}</p>
          ) : (
            <ul>
              {items.map((it) => (
                <li key={it.id}>
                  <button
                    type="button"
                    className={styles.listItem}
                    onClick={() => {
                      setSelected({ type: 'item', item: it });
                      focus(it.lat, it.lng);
                    }}
                  >
                    <span className={styles.tag} data-kind={it.kind}>
                      {CARD_KIND_LABEL[it.kind]}
                    </span>
                    <span className={styles.listName}>{it.title}</span>
                    <span className={styles.muted}>
                      {it.priceLabel} · Col. {it.neighborhood}
                      {me ? ` · ${formatApproxDistance(distanceKm(me, it))}` : ''}
                    </span>
                  </button>
                </li>
              ))}
              {couriers.map((c) => (
                <li key={c.id}>
                  <button
                    type="button"
                    className={styles.listItem}
                    onClick={() => {
                      setSelected({ type: 'courier', courier: c });
                      focus(c.lat, c.lng);
                    }}
                  >
                    <span className={styles.tag} data-kind="COURIER">
                      Repartidor
                    </span>
                    <span className={styles.listName}>
                      {c.firstName} · {COURIER_VEHICLE_LABEL[c.vehicle]}
                    </span>
                    <span className={styles.muted}>Reparte a {c.radiusKm} km{c.zoneLabel ? ` de ${c.zoneLabel}` : ''}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}

function Legend() {
  return (
    <details className={styles.legend}>
      <summary>Qué es cada figura</summary>
      <ul>
        <li>
          <span className={styles.legendSwatch} style={{ background: KIND_COLOR.SALE }} aria-hidden /> Caja: venta
        </li>
        <li>
          <span className={styles.legendSwatch} style={{ background: KIND_COLOR.RENT }} aria-hidden /> Torre de dos pisos: renta
        </li>
        <li>
          <span className={styles.legendSwatch} style={{ background: KIND_COLOR.SERVICE }} aria-hidden /> Columna con anillo: chamba de barrio
        </li>
        <li>
          <span className={styles.legendSwatch} style={{ background: `linear-gradient(90deg, ${KIND_COLOR.BARTER} 50%, ${BARTER_WANTS_COLOR} 50%)` }} aria-hidden />{' '}
          Barras cruzadas: intercambio (abajo lo que ofrece, arriba lo que busca)
        </li>
        <li>
          <span className={styles.legendSwatch} style={{ background: COURIER_COLOR }} aria-hidden /> Rombo: repartidor en línea
        </li>
        <li>
          <span className={styles.legendMe} aria-hidden /> Punto blanco con aro violeta: tu ubicación (solo la ves tú)
        </li>
      </ul>
      <p className={styles.muted}>Las figuras marcan zonas aproximadas (unos 300 m), nunca domicilios.</p>
    </details>
  );
}

function InfoCard({ selected, me, signedIn, onClose }: { selected: NonNullable<Selected>; me: LatLng | null; signedIn: boolean; onClose: () => void }) {
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => closeRef.current?.focus(), [selected]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  if (selected.type === 'courier') {
    const c = selected.courier;
    return (
      <aside className={styles.card} aria-label={`Repartidor ${c.firstName}`}>
        <button ref={closeRef} type="button" className={styles.close} onClick={onClose} aria-label="Cerrar">
          ×
        </button>
        <span className={styles.tag} data-kind="COURIER">
          Repartidor en línea
        </span>
        <h2 className={styles.cardTitle}>
          {c.firstName} · {COURIER_VEHICLE_LABEL[c.vehicle]}
        </h2>
        <p className={styles.muted}>
          Reparte a {c.radiusKm} km a la redonda{c.zoneLabel ? ` de ${c.zoneLabel}` : ''}
          {me ? ` · su zona está ${formatApproxDistance(distanceKm(me, c))}` : ''}.
        </p>
        <p className={styles.note}>
          Para pedir una entrega, cierra un trato en el chat y toca «Pedir repartidor». Los repartidores en línea cerca de la recogida verán tu solicitud.
        </p>
        <Link href="/repartidor" className={styles.secondary}>
          Quiero repartir
        </Link>
      </aside>
    );
  }

  const it = selected.item;
  const isService = it.kind === 'SERVICE';
  const back = '/mapa';
  return (
    <aside className={styles.card} aria-label={it.title}>
      <button ref={closeRef} type="button" className={styles.close} onClick={onClose} aria-label="Cerrar">
        ×
      </button>
      <div className={styles.cardHead}>
        {it.image && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={it.image} alt="" className={styles.thumb} width={64} height={64} loading="lazy" />
        )}
        <div className={styles.cardHeadText}>
          <span className={styles.tag} data-kind={it.kind}>
            {isService ? 'Chamba de barrio' : CARD_KIND_LABEL[it.kind]}
          </span>
          <h2 className={styles.cardTitle}>{it.title}</h2>
        </div>
      </div>

      {it.kind === 'BARTER' ? (
        <dl className={styles.cross}>
          <div>
            <dt>Ofrezco</dt>
            <dd>{it.title}</dd>
          </div>
          <div>
            <dt>Busco</dt>
            <dd>{it.wants.length ? it.wants.join(', ') : 'Escucha propuestas'}</dd>
          </div>
        </dl>
      ) : (
        <p className={styles.price}>{it.priceLabel}</p>
      )}

      <p className={styles.muted}>
        Col. {it.neighborhood}
        {me ? ` · ${formatApproxDistance(distanceKm(me, it))}` : ''}
        {it.approxFromColonia ? ' · zona de la colonia' : ' · zona aproximada'}
      </p>

      <div className={styles.actions}>
        <Link href={it.href} className={styles.secondary}>
          Ver detalle
        </Link>
        <form action={startConversationAction}>
          <input type="hidden" name={isService ? 'serviceId' : 'listingId'} value={it.id} />
          <input type="hidden" name="back" value={back} />
          <button type="submit" className={styles.primary}>
            {signedIn ? (it.kind === 'BARTER' ? 'Proponer intercambio' : 'Negociar') : 'Entra para negociar'}
          </button>
        </form>
      </div>
    </aside>
  );
}

// ───────────── Capas del mapa ─────────────

const EMPTY = { type: 'FeatureCollection' as const, features: [] };

function setupLayers(map: MLMap) {
  if (map.getSource('fig-poly')) return;
  map.addSource('fig-poly', { type: 'geojson', data: EMPTY });
  map.addSource('fig-pts', { type: 'geojson', data: EMPTY, cluster: true, clusterMaxZoom: 12, clusterRadius: 46 });

  // Grupos al alejar.
  map.addLayer({
    id: 'fig-cluster',
    type: 'circle',
    source: 'fig-pts',
    filter: ['has', 'point_count'],
    paint: {
      'circle-color': 'rgba(124, 77, 255, 0.35)',
      'circle-stroke-color': '#bb86fc',
      'circle-stroke-width': 1.5,
      'circle-radius': ['step', ['get', 'point_count'], 16, 10, 22, 50, 28],
    },
  });
  map.addLayer({
    id: 'fig-cluster-count',
    type: 'symbol',
    source: 'fig-pts',
    filter: ['has', 'point_count'],
    layout: { 'text-field': ['get', 'point_count_abbreviated'], 'text-size': 13, 'text-font': ['Noto Sans Regular'] },
    paint: { 'text-color': '#ffffff' },
  });
  // Puntos sueltos con zoom lejano.
  map.addLayer({
    id: 'fig-dot',
    type: 'circle',
    source: 'fig-pts',
    maxzoom: FIGURE_MIN_ZOOM,
    filter: ['!', ['has', 'point_count']],
    paint: { 'circle-color': ['get', 'color'], 'circle-radius': 6, 'circle-stroke-color': '#0b0618', 'circle-stroke-width': 2 },
  });
  // Brillo neón en el piso: también es la zona de toque.
  map.addLayer({
    id: 'fig-glow',
    type: 'circle',
    source: 'fig-pts',
    minzoom: FIGURE_MIN_ZOOM,
    filter: ['!', ['has', 'point_count']],
    paint: {
      'circle-color': ['get', 'color'],
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 12.5, 10, 15, 22, 18, 60],
      'circle-blur': 1,
      'circle-opacity': 0.55,
      'circle-pitch-alignment': 'map',
    },
  });
  map.addLayer({
    id: 'fig-3d',
    type: 'fill-extrusion',
    source: 'fig-poly',
    minzoom: FIGURE_MIN_ZOOM,
    paint: {
      'fill-extrusion-color': ['get', 'color'],
      'fill-extrusion-height': ['get', 'top'],
      'fill-extrusion-base': ['get', 'base'],
      'fill-extrusion-opacity': 0.92,
      'fill-extrusion-vertical-gradient': true,
    },
  });
}

/** Las figuras emergen del piso en ~0.6 s. Sin animación si el vecino pidió menos movimiento. */
function rise(map: MLMap) {
  if (prefersReducedMotion()) return;
  const start = performance.now();
  const D = 650;
  let frame = 0;
  const step = (now: number) => {
    const t = Math.min(1, (now - start) / D);
    const k = 1 - Math.pow(1 - t, 3);
    if (!map.getLayer('fig-3d')) return;
    map.setPaintProperty('fig-3d', 'fill-extrusion-height', ['*', ['get', 'top'], k]);
    map.setPaintProperty('fig-3d', 'fill-extrusion-base', ['*', ['get', 'base'], k]);
    if (t < 1) frame = requestAnimationFrame(step);
  };
  frame = requestAnimationFrame(step);
  return () => {
    cancelAnimationFrame(frame);
    if (map.getLayer('fig-3d')) {
      map.setPaintProperty('fig-3d', 'fill-extrusion-height', ['get', 'top']);
      map.setPaintProperty('fig-3d', 'fill-extrusion-base', ['get', 'base']);
    }
  };
}
