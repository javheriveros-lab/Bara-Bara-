'use client';

import {
  CARD_KIND_LABEL,
  COURIER_RADIUS_KM,
  COURIER_STATUS_LABEL,
  COURIER_VEHICLE_LABEL,
  DELIVERY_STATUS_LABEL,
  type CourierProfile,
  type CourierStatus,
  type CourierVehicle,
  type DeliveryView,
  type LatLng,
  type OpenDeliveryRequest,
} from '@bara/shared';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState, useTransition } from 'react';
import { PointPicker } from '@/components/Map/PointPicker';
import {
  deliveryStepAction,
  listMyDeliveriesAction,
  listOpenDeliveriesAction,
  saveCourierAction,
  setCourierStatusAction,
} from '@/lib/delivery-actions';
import { formatMoney } from '@/lib/format';
import { useLiveSocket } from '@/lib/use-live-socket';
import styles from './Delivery.module.css';

const VEHICLES: CourierVehicle[] = ['BIKE', 'MOTO', 'ON_FOOT', 'CAR'];
const RADII = [1, 2, 3, 5, 8, 10, 15].filter((r) => r >= COURIER_RADIUS_KM.min && r <= COURIER_RADIUS_KM.max);
const OPEN_REFRESH_MS = 30_000;

interface Props {
  apiOrigin: string;
  verified: boolean;
  meId: string;
  initialCourier: CourierProfile | null;
  initialOpen: OpenDeliveryRequest[];
  initialMine: { active: DeliveryView[]; recent: DeliveryView[] };
}

export function CourierDashboard({ apiOrigin, verified, meId, initialCourier, initialOpen, initialMine }: Props) {
  const router = useRouter();
  const [courier, setCourier] = useState(initialCourier);
  const [editing, setEditing] = useState(!initialCourier);
  const [open, setOpen] = useState(initialOpen);
  const [mine, setMine] = useState(initialMine);
  const [pending, start] = useTransition();
  const [message, setMessage] = useState<string>();

  const reloadLists = useCallback(() => {
    void listOpenDeliveriesAction().then((r) => r.ok && setOpen(r.data.requests));
    void listMyDeliveriesAction().then((r) => r.ok && setMine(r.data));
  }, []);

  // Solicitudes nuevas cerca (aviso en vivo) y cambios de las propias entregas.
  useLiveSocket(apiOrigin, { 'delivery:open': reloadLists, 'delivery:update': reloadLists } as Record<string, (p: never) => void>, reloadLists);
  useEffect(() => {
    if (courier?.status !== 'ONLINE') return;
    const t = setInterval(reloadLists, OPEN_REFRESH_MS);
    return () => clearInterval(t);
  }, [courier?.status, reloadLists]);

  const setStatus = (status: CourierStatus) =>
    start(async () => {
      setMessage(undefined);
      const r = await setCourierStatusAction(status);
      if (r.ok) {
        setCourier(r.data.courier);
        reloadLists();
      } else setMessage(r.message);
    });

  const accept = (id: string) =>
    start(async () => {
      setMessage(undefined);
      const r = await deliveryStepAction(id, 'accept');
      if (r.ok) router.push(`/entregas/${r.data.id}`);
      else {
        setMessage(r.message);
        reloadLists();
      }
    });

  const myRuns = mine.active.filter((d) => d.courier?.id === meId);
  const myOrders = mine.active.filter((d) => d.courier?.id !== meId);

  return (
    <div className={styles.dashboard}>
      {!verified && (
        <p className={styles.warning}>
          Para repartir necesitas verificar tu identidad: llevas cosas de otros vecinos.{' '}
          <Link href="/perfil/verificacion" className={styles.link}>
            Verificar mi identidad
          </Link>
        </p>
      )}

      {courier && !editing && (
        <section className={styles.card} aria-labelledby="disp">
          <div className={styles.cardHead}>
            <h2 className={styles.cardTitle} id="disp">
              {COURIER_VEHICLE_LABEL[courier.vehicle]} · {courier.radiusKm} km
              {courier.zoneLabel ? ` alrededor de ${courier.zoneLabel}` : ''}
            </h2>
            <button type="button" className={styles.ghost} onClick={() => setEditing(true)}>
              Editar
            </button>
          </div>
          <div className={styles.segmented} role="radiogroup" aria-label="Disponibilidad">
            {(['ONLINE', 'BUSY', 'OFFLINE'] as const).map((s) => (
              <button
                key={s}
                type="button"
                role="radio"
                aria-checked={courier.status === s}
                data-status={s}
                className={styles.segment}
                onClick={() => setStatus(s)}
                disabled={pending || courier.status === s || (s === 'ONLINE' && !verified)}
              >
                {COURIER_STATUS_LABEL[s]}
              </button>
            ))}
          </div>
          <p className={styles.muted}>
            {courier.status === 'ONLINE'
              ? 'Apareces en el mapa como repartidor en el centro aproximado de tu zona (nunca tu ubicación real) y recibes solicitudes cercanas.'
              : courier.status === 'BUSY'
                ? 'Ocupado: no recibes solicitudes nuevas.'
                : 'Fuera de servicio: no apareces en el mapa.'}
          </p>
        </section>
      )}

      {(editing || !courier) && (
        <CourierForm
          initial={courier}
          disabled={!verified}
          onSaved={(c) => {
            setCourier(c);
            setEditing(false);
          }}
          onCancel={courier ? () => setEditing(false) : undefined}
        />
      )}

      {message && (
        <p className={styles.error} role="alert">
          {message}
        </p>
      )}

      {myRuns.length > 0 && (
        <section className={styles.card} aria-labelledby="curso">
          <h2 className={styles.cardTitle} id="curso">
            Tu entrega en curso
          </h2>
          {myRuns.map((d) => (
            <DeliveryRow key={d.id} d={d} />
          ))}
        </section>
      )}

      {courier && (
        <section className={styles.card} aria-labelledby="abiertas">
          <div className={styles.cardHead}>
            <h2 className={styles.cardTitle} id="abiertas">
              Solicitudes cerca de tu zona
            </h2>
            <button type="button" className={styles.ghost} onClick={reloadLists} disabled={pending}>
              Actualizar
            </button>
          </div>
          {courier.status !== 'ONLINE' ? (
            <p className={styles.muted}>Ponte «En línea» para aceptar entregas.</p>
          ) : open.length === 0 ? (
            <p className={styles.muted}>No hay solicitudes en tu radio por ahora. Te avisamos aquí en cuanto alguien pida un repartidor cerca.</p>
          ) : (
            <ul className={styles.requests}>
              {open.map((r) => (
                <li key={r.id} className={styles.request}>
                  <div>
                    <span className={styles.tag} data-kind={r.kind}>
                      {r.kind === 'SERVICE' ? 'Chamba' : CARD_KIND_LABEL[r.kind]}
                    </span>
                    <p className={styles.requestTitle}>{r.itemTitle}</p>
                    <p className={styles.muted}>
                      Recoges a unos {r.fromYouKm.toFixed(1)} km de tu zona · trayecto de {r.tripKm.toFixed(1)} km
                    </p>
                    <p className={styles.muted}>Los puntos exactos de encuentro se muestran al aceptar.</p>
                  </div>
                  <div className={styles.requestSide}>
                    <p className={styles.fee}>{formatMoney(r.fee)}</p>
                    <button type="button" className={styles.primary} onClick={() => accept(r.id)} disabled={pending || myRuns.length > 0}>
                      Aceptar
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
          {myRuns.length > 0 && courier.status === 'BUSY' && <p className={styles.muted}>Termina tu entrega en curso para aceptar otra.</p>}
        </section>
      )}

      {myOrders.length > 0 && (
        <section className={styles.card} aria-labelledby="pedidos">
          <h2 className={styles.cardTitle} id="pedidos">
            Tus pedidos con entrega
          </h2>
          {myOrders.map((d) => (
            <DeliveryRow key={d.id} d={d} />
          ))}
        </section>
      )}

      {mine.recent.length > 0 && (
        <section className={styles.card} aria-labelledby="recientes">
          <h2 className={styles.cardTitle} id="recientes">
            Entregas recientes
          </h2>
          {mine.recent.map((d) => (
            <DeliveryRow key={d.id} d={d} />
          ))}
        </section>
      )}

      <p className={styles.privacy}>
        Tu ubicación en vivo solo se comparte mientras llevas un pedido en camino, y solo con quien envía y quien recibe. En el mapa público apareces en el centro aproximado de tu zona, y solo cuando estás en línea.
      </p>
    </div>
  );
}

function DeliveryRow({ d }: { d: DeliveryView }) {
  return (
    <Link href={`/entregas/${d.id}`} className={styles.deliveryRow}>
      <span className={styles.deliveryStatus} data-status={d.status}>
        {DELIVERY_STATUS_LABEL[d.status]}
      </span>
      <span className={styles.requestTitle}>{d.itemTitle}</span>
      <span className={styles.muted}>
        {formatMoney(d.fee)} · {d.pickup.label} → {d.dropoff.label}
      </span>
    </Link>
  );
}

function CourierForm({
  initial,
  disabled,
  onSaved,
  onCancel,
}: {
  initial: CourierProfile | null;
  disabled: boolean;
  onSaved: (c: CourierProfile) => void;
  onCancel?: () => void;
}) {
  const [vehicle, setVehicle] = useState<CourierVehicle>(initial?.vehicle ?? 'BIKE');
  const [zone, setZone] = useState<LatLng | null>(initial ? { lat: initial.zoneLat, lng: initial.zoneLng } : null);
  const [zoneLabel, setZoneLabel] = useState(initial?.zoneLabel ?? '');
  const [radiusKm, setRadiusKm] = useState(initial?.radiusKm ?? 3);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<string>();
  const [pending, start] = useTransition();

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!zone) return setErrors({ zoneLat: 'Elige en el mapa el centro de la zona donde repartes' });
    setErrors({});
    start(async () => {
      const r = await saveCourierAction({ vehicle, zoneLat: zone.lat, zoneLng: zone.lng, zoneLabel, radiusKm });
      if (r.ok) onSaved(r.data.courier);
      else {
        setMessage(r.message);
        if (r.fields) setErrors(r.fields);
      }
    });
  };

  return (
    <form className={styles.card} onSubmit={submit} noValidate aria-label="Datos de repartidor">
      <h2 className={styles.cardTitle}>{initial ? 'Editar mis datos de repartidor' : 'Activar modo repartidor'}</h2>
      <fieldset className={styles.vehicles}>
        <legend className={styles.label}>¿Cómo repartes?</legend>
        {VEHICLES.map((v) => (
          <label key={v} className={styles.vehicle} data-checked={vehicle === v}>
            <input type="radio" name="vehicle" value={v} checked={vehicle === v} onChange={() => setVehicle(v)} />
            {COURIER_VEHICLE_LABEL[v]}
          </label>
        ))}
      </fieldset>

      <PointPicker
        mode="zone"
        label="Centro de tu zona de reparto"
        hint="Elige una esquina o punto conocido, no tu casa. Se guarda redondeado a unos 300 m."
        value={zone}
        onChange={setZone}
        color="#ff1744"
        error={errors.zoneLat ?? errors.zoneLng}
      />

      <div className={styles.split}>
        <label className={styles.field}>
          <span>Nombre de la zona (opcional)</span>
          <input value={zoneLabel} onChange={(e) => setZoneLabel(e.target.value)} maxLength={60} placeholder="Ej. Portales" />
          {errors.zoneLabel && <span className={styles.error}>{errors.zoneLabel}</span>}
        </label>
        <label className={styles.field}>
          <span>¿Hasta dónde llegas?</span>
          <select value={radiusKm} onChange={(e) => setRadiusKm(Number(e.target.value))}>
            {RADII.map((r) => (
              <option key={r} value={r}>
                {r} km a la redonda
              </option>
            ))}
          </select>
        </label>
      </div>

      {message && (
        <p className={styles.error} role="alert">
          {message}
        </p>
      )}
      <div className={styles.row}>
        <button type="submit" className={styles.primary} disabled={pending || disabled}>
          {pending ? 'Guardando…' : initial ? 'Guardar' : 'Activar modo repartidor'}
        </button>
        {onCancel && (
          <button type="button" className={styles.ghost} onClick={onCancel} disabled={pending}>
            Cancelar
          </button>
        )}
      </div>
    </form>
  );
}
