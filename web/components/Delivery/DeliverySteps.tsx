import { DELIVERY_STATUS_LABEL, DELIVERY_STEPS, type DeliveryStatus } from '@bara/shared';
import styles from './Delivery.module.css';

/** Avance de la entrega: solicitado → asignado → en camino → entregado (o cancelado). */
export function DeliverySteps({ status, compact = false }: { status: DeliveryStatus; compact?: boolean }) {
  if (status === 'CANCELLED') {
    return (
      <p className={styles.cancelled} role="status">
        Entrega cancelada
      </p>
    );
  }
  const at = DELIVERY_STEPS.indexOf(status);
  return (
    <ol className={compact ? `${styles.steps} ${styles.stepsCompact}` : styles.steps} aria-label="Avance de la entrega">
      {DELIVERY_STEPS.map((s, i) => (
        <li key={s} data-state={i < at ? 'done' : i === at ? 'current' : 'todo'} aria-current={i === at ? 'step' : undefined}>
          <span className={styles.stepDot} aria-hidden />
          <span className={styles.stepLabel}>{DELIVERY_STATUS_LABEL[s]}</span>
        </li>
      ))}
    </ol>
  );
}
