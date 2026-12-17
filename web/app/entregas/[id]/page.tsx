import type { DeliveryView } from '@bara/shared';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { DeliveryTracker } from '@/components/Delivery/DeliveryTracker';
import { apiFetch } from '@/lib/api';
import { publicApiOrigin } from '@/lib/env';
import { getSessionToken, requireUser } from '@/lib/session';
import styles from '../entregas.module.css';

export const metadata: Metadata = { title: 'Entrega · Bara Bara', robots: { index: false } };

/** Seguimiento de una entrega: solo para quien envía, quien recibe y el repartidor asignado. */
export default async function EntregaPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[a-f0-9]{24}$/i.test(id)) notFound();
  await requireUser(`/entregas/${id}`);
  const res = await apiFetch<DeliveryView>(`/deliveries/${id}`, { token: await getSessionToken() });
  if (!res.ok) {
    if (res.status === 404 || res.status === 403) notFound();
    throw new Error('No pudimos cargar la entrega');
  }
  return (
    <main className={styles.main}>
      <DeliveryTracker initial={res.data} apiOrigin={publicApiOrigin()} />
    </main>
  );
}
