'use client';

import {
  COURIER_VEHICLE_LABEL,
  type CardKind,
  distanceKm,
  formatApproxDistance,
  type LatLng,
  type MapCourier,
  type MapItem,
  PRIVACY_GRID_DEG,
} from '@bara/shared';
import type { GeoJSONSource, Map as MLMap } from 'maplibre-gl';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { startConversationAction } from '../../lib/chat-actions';
import { loadMapAction } from '../../lib/map-actions';
import { buildCouriers, buildPoints, COURIER_COLOR, KIND_COLOR, MAP_ICON } from './figures';
import { addPinIcons, addPinSources, LOWEST_PIN_LAYER, PIN_LAYERS, pinBoxes, setPinOpacity, setPins, setSelectedPin } from './iconLayers';
import styles from './Map.module.css';
import { prefersReducedMotion, useMap } from './useMap';
import { MAX_ACCURACY_M, type UserPosition, useUserLocation } from './useUserLocation';

type Filter = 'SALE_RENT' | 'SERVICE' | 'BARTER' | 'COURIER';

const FILTERS: { id: Filter; label: string; color: string }[] = [
  { id: 'SALE_RENT', label: 'Venta y renta', color: KIND_COLOR.SALE },
  { id: 'SERVICE', label: MAP_ICON.SERVICE.label, color: KIND_COLOR.SERVICE },
  { id: 'BARTER', label: MAP_ICON.BARTER.label, color: KIND_COLOR.BARTER },
  { id: 'COURIER', label: 'Repartidores', color: COURIER_COLOR },
];

/** Debajo de este zoom un repartidor es un punto; encima, su figura 3D. */
const COURIER_3D_ZOOM = 12.5;
/** Más lejos, un ícono puede cubrir a los de otra categoría: se avisa que hay que acercarse. */
const CROWDED_ZOOM = 12.5;
/** Si un grupo solo se separaría más allá de este zoom, sus publicaciones comparten zona. */
const SAME_SPOT_ZOOM = 18;
/** Publicaciones a menos de esto se enciman a cualquier zoom útil: se hojean en una sola tarjeta. */
const SAME_SPOT_KM = 0.06;
const COURIER_LAYERS = ['courier-3d', 'courier-glow', 'courier-dot'];
const HIT_LAYERS = [...COURIER_LAYERS, ...PIN_LAYERS];

/**
 * Área que se pide a la API, redondeada hacia afuera a la cuadrícula de privacidad (~330 m).
 * Al centrar el mapa en ti, la caja exacta delataría tu posición; así solo se sabe la zona.
 */
const outward = (deg: number, round: (n: number) => number) => round(deg / PRIVACY_GRID_DEG) * PRIVACY_GRID_DEG;

/** `group`: ids de todo lo publicado en la misma zona, para pasar de uno a otro. */
type Selected = { type: 'item'; item: MapItem; group?: string[] } | { type: 'courier'; courier: MapCourier } | null;
type LoadState = 'loading' | 'ready' | 'offline';

export function MapExplorer({ signedIn, initialView }: { signedIn: boolean; initialView?: { lat: number; lng: number; zoom: number } | null }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const { map, failed } = useMap(containerRef, {
    // Inclinado para que se sienta 3D, sin juntar tanto los íconos del fondo.
    pitch: 42,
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
  const [iconsReady, setIconsReady] = useState(false);

  const selectedId = selected ? (selected.type === 'item' ? selected.item.id : selected.courier.id) : null;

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
    let alive = true;
    setupLayers(map);
    // Si las imágenes fallan quedan los puntos de color, que también se pueden tocar.
    addPinIcons(map, 'courier-dot', () => alive).then(
      () => alive && setIconsReady(true),
      () => undefined,
    );
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onMove = () => {
      clearTimeout(timer);
      timer = setTimeout(() => void refresh(map), 300);
      setZoomedOut(map.getZoom() < CROWDED_ZOOM);
    };
    map.on('moveend', onMove);
    onMove();
    return () => {
      alive = false;
      clearTimeout(timer);
      map.off('moveend', onMove);
    };
  }, [map, refresh]);

  // Todo aparece con suavidad la primera vez y al cambiar filtros (no en cada arrastre).
  const riseRef = useRef(true);

  // Cambio de filtros: se vuelve a pedir y todo vuelve a aparecer.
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

  // Publicaciones y repartidores. El elegido se dibuja aparte, más grande.
  useEffect(() => {
    if (map) setPins(map, items);
  }, [map, items]);
  useEffect(() => {
    if (map) setData(map, 'courier-pts', buildPoints(couriers));
  }, [map, couriers]);
  useEffect(() => {
    if (map) setData(map, 'courier-poly', buildCouriers(couriers, selectedId));
  }, [map, couriers, selectedId]);
  useEffect(() => {
    if (map) setSelectedPin(map, items.find((i) => i.id === selectedId));
  }, [map, items, selectedId, iconsReady]);
  useEffect(() => {
    if (!map || !iconsReady || !riseRef.current || items.length + couriers.length === 0) return;
    riseRef.current = false;
    return rise(map);
  }, [map, items, couriers, iconsReady]);

  // Clic o toque: primero lo que está justo bajo el dedo y luego lo cercano.
  useEffect(() => {
    if (!map) return;
    let alive = true;
    const hit = (x: number, y: number, pad: number) =>
      map.queryRenderedFeatures(
        [
          [x - pad, y - pad],
          [x + pad, y + pad],
        ],
        { layers: HIT_LAYERS.filter((l) => map.getLayer(l)) },
      )[0];

    /** Abre la tarjeta junto con todo lo publicado en ese mismo punto, aunque sea de otra categoría. */
    const openItem = (item: MapItem) => {
      const near = items.filter((i) => i.id !== item.id && distanceKm(i, item) < SAME_SPOT_KM);
      setSelected({ type: 'item', item, group: [item, ...near].map((i) => i.id) });
      revealAboveSheet(map, item);
    };

    const openGroup = async (sourceId: string, clusterId: number, center: [number, number]) => {
      const source = map.getSource(sourceId) as GeoJSONSource;
      const zoom = await source.getClusterExpansionZoom(clusterId);
      if (!alive) return;
      if (zoom <= SAME_SPOT_ZOOM) {
        map.easeTo({ center, zoom: zoom + 0.3, duration: prefersReducedMotion() ? 0 : 600 });
        return;
      }
      const [leaf] = await source.getClusterLeaves(clusterId, 1, 0);
      const first = items.find((i) => i.id === leaf?.properties?.fid);
      if (alive && first) openItem(first);
    };

    const onClick = (e: { point: { x: number; y: number } }) => {
      const f = hit(e.point.x, e.point.y, 1) ?? hit(e.point.x, e.point.y, 22);
      if (!f) return setSelected(null);
      const p = f.properties ?? {};
      if (p.cluster) {
        // Si los datos cambiaron justo al tocar, el grupo ya no existe: basta con tocar otra vez.
        void openGroup(f.source, Number(p.cluster_id), (f.geometry as GeoJSON.Point).coordinates as [number, number]).catch(() => undefined);
        return;
      }
      const fid = String(p.fid ?? '');
      const item = items.find((x) => x.id === fid);
      const courier = couriers.find((x) => x.id === fid);
      if (item) openItem(item);
      else if (courier) {
        setSelected({ type: 'courier', courier });
        revealAboveSheet(map, courier);
      }
    };
    const onHover = (e: { point: { x: number; y: number } }) => {
      map.getCanvas().style.cursor = hit(e.point.x, e.point.y, 1) ? 'pointer' : '';
    };
    map.on('click', onClick);
    map.on('mousemove', onHover);
    return () => {
      alive = false;
      map.off('click', onClick);
      map.off('mousemove', onHover);
    };
  }, [map, items, couriers]);

  // Si la figura elegida sale del área (otro filtro), se cierra la tarjeta.
  useEffect(() => {
    if (selectedId && ![...items, ...couriers].some((i) => i.id === selectedId)) setSelected(null);
  }, [items, couriers, selectedId]);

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
  const { me, locating, error: geoError, locate } = useUserLocation(map, { follow: true, below: LOWEST_PIN_LAYER, obstacles: pinBoxes, onLocated: flyToMe });
  const geoNote =
    geoError ??
    (me && me.accuracy > MAX_ACCURACY_M
      ? `Tu señal es débil: el punto puede variar ${me.accuracy < 1000 ? `unos ${Math.round(me.accuracy / 50) * 50} m` : `cerca de ${(me.accuracy / 1000).toFixed(1)} km`}.`
      : null);

  const focus = (lat: number, lng: number) =>
    map?.flyTo({ center: [lng, lat], zoom: Math.max(map.getZoom(), 15.5), offset: sheetOffset(map), duration: prefersReducedMotion() ? 0 : 900 });

  // Varias publicaciones en la misma zona: la tarjeta pasa a la siguiente que siga en el mapa.
  const group = selected?.type === 'item' ? (selected.group ?? []).flatMap((id) => items.find((i) => i.id === id) ?? []) : [];
  const groupAt = group.findIndex((i) => i.id === selectedId);
  const nextInGroup = () => {
    if (selected?.type === 'item') setSelected({ ...selected, item: group[(groupAt + 1) % group.length] });
  };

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
          {status}
          {zoomedOut && load === 'ready' && total > 1 && !truncated ? ' · acerca el mapa para ver todo' : ''}
        </p>

        <Legend />

        {selected && (
          <InfoCard
            selected={selected}
            me={me}
            signedIn={signedIn}
            position={group.length > 1 ? `${groupAt + 1} de ${group.length} en esta zona` : null}
            onClose={() => setSelected(null)}
            onNext={nextInGroup}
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
                      {MAP_ICON[it.kind].label}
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
      <summary>Cómo leer el mapa</summary>
      <ul>
        <li>
          <span className={styles.legendCount} aria-hidden>
            3
          </span>{' '}
          Contador: varias publicaciones juntas, toca para abrirlas
        </li>
        <li>
          <span className={styles.legendDot} aria-hidden /> Punto de color: ahí hay otra publicación, acerca el mapa
        </li>
        <li>
          <span className={styles.legendSwatch} style={{ background: COURIER_COLOR }} aria-hidden /> Rombo: repartidor en línea
        </li>
        <li>
          <span className={styles.legendMe} aria-hidden /> Punto blanco: tu lugar exacto cuando el pin «Mi ubicación» se hace a un lado. Solo lo ves tú
        </li>
      </ul>
      <p className={styles.muted}>Los íconos marcan zonas aproximadas (unos 300 m), nunca domicilios.</p>
    </details>
  );
}

function InfoCard({ selected, me, signedIn, position, onClose, onNext }: { selected: NonNullable<Selected>; me: LatLng | null; signedIn: boolean; position: string | null; onClose: () => void; onNext: () => void }) {
  const closeRef = useRef<HTMLButtonElement>(null);
  // Al hojear una zona el foco se queda en «Ver siguiente».
  const group = selected.type === 'item' ? selected.group : undefined;
  const focusKey = group ? group.join() : selected.type === 'item' ? selected.item.id : selected.courier.id;
  useEffect(() => closeRef.current?.focus(), [focusKey]);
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
      {position && (
        <div className={styles.pager}>
          <span role="status">{position}</span>
          <button type="button" className={styles.tool} onClick={onNext}>
            Ver siguiente
          </button>
        </div>
      )}
      <div className={styles.cardHead}>
        {it.image && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={it.image} alt="" className={styles.thumb} width={64} height={64} loading="lazy" />
        )}
        <div className={styles.cardHeadText}>
          <span className={styles.tag} data-kind={it.kind}>
            {MAP_ICON[it.kind].label}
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

const setData = (map: MLMap, id: string, data: GeoJSON.FeatureCollection) => (map.getSource(id) as GeoJSONSource | undefined)?.setData(data);

/** En celular la tarjeta cubre la mitad de abajo: lo elegido se acomoda en la mitad de arriba. */
const sheetOffset = (map: MLMap): [number, number] =>
  window.matchMedia('(max-width: 860px)').matches ? [0, -map.getContainer().clientHeight * 0.22] : [0, 0];

function revealAboveSheet(map: MLMap, at: LatLng) {
  const offset = sheetOffset(map);
  const height = map.getContainer().clientHeight;
  if (!offset[1] || map.project([at.lng, at.lat]).y < height * 0.35) return;
  map.easeTo({ center: [at.lng, at.lat], offset, duration: prefersReducedMotion() ? 0 : 400 });
}

function setupLayers(map: MLMap) {
  if (map.getSource('courier-pts')) return;
  addPinSources(map);
  map.addSource('courier-poly', { type: 'geojson', data: EMPTY });
  map.addSource('courier-pts', { type: 'geojson', data: EMPTY });
  map.addLayer({
    id: 'courier-dot',
    type: 'circle',
    source: 'courier-pts',
    maxzoom: COURIER_3D_ZOOM,
    paint: { 'circle-color': COURIER_COLOR, 'circle-radius': 6, 'circle-stroke-color': '#0b0618', 'circle-stroke-width': 2 },
  });
  // Brillo neón en el piso: también es la zona de toque.
  map.addLayer({
    id: 'courier-glow',
    type: 'circle',
    source: 'courier-pts',
    minzoom: COURIER_3D_ZOOM,
    paint: {
      'circle-color': COURIER_COLOR,
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 12.5, 10, 15, 22, 18, 60],
      'circle-blur': 1,
      'circle-opacity': 0.55,
      'circle-pitch-alignment': 'map',
    },
  });
  map.addLayer({
    id: 'courier-3d',
    type: 'fill-extrusion',
    source: 'courier-poly',
    minzoom: COURIER_3D_ZOOM,
    paint: {
      'fill-extrusion-color': ['get', 'color'],
      'fill-extrusion-height': ['get', 'top'],
      'fill-extrusion-base': ['get', 'base'],
      'fill-extrusion-opacity': 0.92,
      'fill-extrusion-vertical-gradient': true,
    },
  });
}

/** Los íconos aparecen y los repartidores emergen del piso en ~0.6 s. Sin animación si el vecino pidió menos movimiento. */
function rise(map: MLMap) {
  if (prefersReducedMotion()) return;
  const start = performance.now();
  const D = 650;
  let frame = 0;
  const paint = (k: number) => {
    if (!map.getLayer('courier-3d')) return;
    setPinOpacity(map, k);
    map.setPaintProperty('courier-3d', 'fill-extrusion-height', ['*', ['get', 'top'], k]);
    map.setPaintProperty('courier-3d', 'fill-extrusion-base', ['*', ['get', 'base'], k]);
  };
  const step = (now: number) => {
    const t = Math.min(1, Math.max(0, (now - start) / D));
    paint(1 - Math.pow(1 - t, 3));
    if (t < 1) frame = requestAnimationFrame(step);
  };
  frame = requestAnimationFrame(step);
  return () => {
    cancelAnimationFrame(frame);
    if (map.style) paint(1);
  };
}
