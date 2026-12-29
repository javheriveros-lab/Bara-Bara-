'use client';

import { useActionState } from 'react';
import { cancelDealByAdminAction } from '@/lib/account-actions';
import type { FormState } from '@/lib/form-state';
import styles from './admin.module.css';

/** Cancela un trato confirmado que se cayó, junto con su comisión. Pide motivo y confirmación. */
export function CancelDealForm({ dealId }: { dealId: string }) {
  const [state, action, pending] = useActionState<FormState, FormData>(cancelDealByAdminAction, {});
  const noteId = `note-${dealId}`;
  const error = state.fields?.note ?? (state.message !== 'Listo' ? state.message : undefined);

  return (
    <form action={action} className={styles.review}>
      <input type="hidden" name="dealId" value={dealId} />
      <label htmlFor={noteId} className={styles.noteLabel}>
        Motivo de la cancelación (registro interno; los vecinos no lo ven)
      </label>
      <input
        id={noteId}
        name="note"
        required
        minLength={5}
        maxLength={300}
        className={styles.noteInput}
        placeholder="Ej. No hubo pago ni entrega"
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${noteId}-error` : undefined}
      />
      {error && (
        <p id={`${noteId}-error`} className={styles.error} role="alert">
          {error}
        </p>
      )}
      <div className={styles.actions}>
        <button
          type="submit"
          className={styles.reject}
          disabled={pending}
          onClick={(e) => {
            if (!confirm('¿Cancelar este trato y su comisión? No se puede deshacer.')) e.preventDefault();
          }}
        >
          {pending ? 'Cancelando…' : 'Cancelar trato y comisión'}
        </button>
      </div>
    </form>
  );
}
