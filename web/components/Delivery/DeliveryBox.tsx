'use client';

import {
  COURIER_VEHICLE_LABEL,
  DELIVERY_STATUS_LABEL,
  type DeliveryView,
  type LatLng,
} from '@bara/shared';
import Link from 'next/link';
import { useEffect, useState, useTransition } from 'react';
import { PointPicker } from '@/components/Map/PointPicker';
import { deliveryStepAction, getDealDeliveryAction, requestDeliveryAction } from '@/lib/delivery-actions';
import { formatMoney } from '@/lib/format';
import { DeliverySteps } from './DeliverySteps';
import styles from './Delivery.module.css';

/** La entrega tal como llega por socket (sin `role`, que depende de quién mira). */
export type LiveDelivery = Omit<DeliveryView, 'role'>;

const ACTIVE = new Set(['REQUESTED', 'ASSIGNED', 'EN_ROUTE']);

/**
 * Entrega local de un trato confirmado, dentro del chat: pedir repartidor o ver el avance.
 * `live` llega por el socket de la sala (delivery:update) y manda sobre lo cargado al abrir.
 */
export function DeliveryBox({ dealId, live }: { dealId: string; live: LiveDelivery | null }) {
  const [loaded, setLoaded] = useState<LiveDelivery | null | undefined>(undefined);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    let alive = true;
    getDealDeliveryAction(dealId).then((r) => alive && setLoaded(r.ok ? r.data.delivery : null));
    return () => {
      alive = false;
    };
  }, [dealId]);

  const current = live && live.dealId === dealId ? live : loaded;
  if (current === undefined) return <p className={styles.muted}>Cargando entrega…</p>;

  if (current && ACTIVE.has(current.status)) return <ActiveDelivery delivery={current} onChange={setLoaded} />;

  if (open) {
    return (
      <DeliveryRequestForm
        dealId={dealId}
        onCancel={() => setOpen(false)}
        onDone={(d) => {
          setLoaded(d);
          setOpen(false);
        }}
      />
    );
  }

  return (
    <div className={styles.box}>
      {current?.status === 'DELIVERED' && (
        <p className={styles.done}>
          Entregado ✓{current.distanceKm >= 0.1 ? ` · recorrido de ${current.distanceKm.toFixed(1)} km` : ''}
        </p>
      )}
      {current?.status === 'CANCELLED' && <p className={styles.muted}>La última entrega se canceló.</p>}
      <p className={styles.text}>¿Alguien de la colonia lo lleva? Pide un repartidor: tú propones la tarifa y Bara Bara no cobra comisión por la entrega.</p>
      <button type="button" className={styles.primary} onClick={() => setOpen(true)}>
        Pedir repartidor
      </button>
    </div>
  );
}

function ActiveDelivery({ delivery, onChange }: { delivery: LiveDelivery; onChange: (d: LiveDelivery) => void }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string>();
  const cancel = () => {
    if (!window.confirm('¿Cancelar la entrega? Si ya va en camino, el rastreo se detiene.')) return;
    start(async () => {
      const r = await deliveryStepAction(delivery.id, 'cancel');
      if (r.ok) onChange(r.data);
      else setError(r.message);
    });
  };

  return (
    <div className={styles.box} aria-label="Entrega">
      <p className={styles.text}>
        <strong>Entrega: {DELIVERY_STATUS_LABEL[delivery.status]}</strong> · {formatMoney(delivery.fee)} para el repartidor
      </p>
      <DeliverySteps status={delivery.status} compact />
      {delivery.courier ? (
        <p className={styles.muted}>
          Repartidor: {delivery.courier.displayName}
          {delivery.courier.vehicle ? ` · ${COURIER_VEHICLE_LABEL[delivery.courier.vehicle]}` : ''}
        </p>
      ) : (
        <p className={styles.muted}>Esperando a que un repartidor cercano la acepte…</p>
      )}
      <div className={styles.row}>
        <Link href={`/entregas/${delivery.id}`} className={styles.primary}>
          {delivery.status === 'EN_ROUTE' ? 'Ver recorrido en vivo' : 'Ver entrega'}
        </Link>
        <button type="button" className={styles.ghost} onClick={cancel} disabled={pending}>
          {pending ? 'Cancelando…' : 'Cancelar entrega'}
        </button>
      </div>
      {error && <p className={styles.error}>{error}</p>}
    </div>
  );
}

function DeliveryRequestForm({ dealId, onCancel, onDone }: { dealId: string; onCancel: () => void; onDone: (d: LiveDelivery) => void }) {
  const [pickup, setPickup] = useState<LatLng | null>(null);
  const [dropoff, setDropoff] = useState<LatLng | null>(null);
  const [pickupLabel, setPickupLabel] = useState('');
  const [dropoffLabel, setDropoffLabel] = useState('');
  const [fee, setFee] = useState('');
  const [notes, setNotes] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<string>();
  const [pending, start] = useTransition();

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const local: Record<string, string> = {};
    if (!pickup) local.pickup = 'Elige en el mapa dónde se recoge';
    if (!dropoff) local.dropoff = 'Elige en el mapa dónde se entrega';
    if (pickupLabel.trim().length < 3) local.pickupLabel = 'Describe el punto de recogida';
    if (dropoffLabel.trim().length < 3) local.dropoffLabel = 'Describe el punto de entrega';
    const feeNum = Number(fee.replace(/[$,\s]/g, ''));
    if (!Number.isFinite(feeNum) || feeNum < 10) local.fee = 'La tarifa mínima es de $10';
    setErrors(local);
    setMessage(undefined);
    if (Object.keys(local).length || !pickup || !dropoff) return;
    start(async () => {
      const r = await requestDeliveryAction(dealId, {
        pickupLat: pickup.lat,
        pickupLng: pickup.lng,
        pickupLabel,
        dropoffLat: dropoff.lat,
        dropoffLng: dropoff.lng,
        dropoffLabel,
        fee: feeNum,
        notes,
      });
      if (r.ok) onDone(r.data);
      else {
        setMessage(r.message);
        if (r.fields) setErrors(r.fields);
      }
    });
  };

  return (
    <form className={styles.form} onSubmit={submit} noValidate aria-label="Pedir repartidor">
      <p className={styles.formTitle}>Pedir repartidor</p>
      <p className={styles.warning}>
        Usa puntos de encuentro públicos (una esquina, la entrada del metro, una tienda). No escribas domicilios: solo los verán ustedes dos y el repartidor que acepte.
      </p>

      <PointPicker mode="meeting" label="¿Dónde se recoge?" value={pickup} onChange={setPickup} color="#bb86fc" error={errors.pickup ?? errors.pickupLat} />
      <label className={styles.field}>
        <span>Punto de recogida</span>
        <input value={pickupLabel} onChange={(e) => setPickupLabel(e.target.value)} maxLength={80} placeholder="Ej. Afuera del metro Portales" aria-invalid={!!errors.pickupLabel} />
        {errors.pickupLabel && <span className={styles.error}>{errors.pickupLabel}</span>}
      </label>

      <PointPicker mode="meeting" label="¿Dónde se entrega?" value={dropoff} onChange={setDropoff} reference={pickup} color="#5eead4" error={errors.dropoff ?? errors.dropoffLat} />
      <label className={styles.field}>
        <span>Punto de entrega</span>
        <input value={dropoffLabel} onChange={(e) => setDropoffLabel(e.target.value)} maxLength={80} placeholder="Ej. Entrada norte del Parque de los Venados" aria-invalid={!!errors.dropoffLabel} />
        {errors.dropoffLabel && <span className={styles.error}>{errors.dropoffLabel}</span>}
      </label>

      <div className={styles.split}>
        <label className={styles.field}>
          <span>Tarifa para el repartidor</span>
          <input inputMode="decimal" value={fee} onChange={(e) => setFee(e.target.value)} placeholder="$60" aria-invalid={!!errors.fee} />
          {errors.fee && <span className={styles.error}>{errors.fee}</span>}
        </label>
        <label className={styles.field}>
          <span>Notas (opcional)</span>
          <input value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={200} placeholder="Ej. Es frágil, va en caja" />
        </label>
      </div>
      <p className={styles.muted}>0% de comisión: la tarifa se le paga completa al repartidor al entregar.</p>

      {message && (
        <p className={styles.error} role="alert">
          {message}
        </p>
      )}
      <div className={styles.row}>
        <button type="submit" className={styles.primary} disabled={pending}>
          {pending ? 'Pidiendo…' : 'Pedir repartidor'}
        </button>
        <button type="button" className={styles.ghost} onClick={onCancel} disabled={pending}>
          Volver
        </button>
      </div>
    </form>
  );
}
