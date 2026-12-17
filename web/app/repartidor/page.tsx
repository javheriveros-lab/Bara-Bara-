import type { CourierProfile, DeliveryView, OpenDeliveryRequest } from '@bara/shared';
import type { Metadata } from 'next';
import { CourierDashboard } from '@/components/Delivery/CourierDashboard';
import { apiFetch } from '@/lib/api';
import { publicApiOrigin } from '@/lib/env';
import { getSessionToken, requireUser } from '@/lib/session';
import styles from './repartidor.module.css';

export const metadata: Metadata = { title: 'Modo repartidor · Bara Bara', robots: { index: false } };

/** Modo repartidor: perfil (vehículo, zona, radio), disponibilidad, solicitudes cercanas y entregas. */
export default async function RepartidorPage() {
  const user = await requireUser('/repartidor');
  const token = await getSessionToken();
  const [courier, open, mine] = await Promise.all([
    apiFetch<{ courier: CourierProfile | null }>('/couriers/me', { token }),
    apiFetch<{ requests: OpenDeliveryRequest[] }>('/deliveries/open', { token }),
    apiFetch<{ active: DeliveryView[]; recent: DeliveryView[] }>('/deliveries/mine', { token }),
  ]);
  return (
    <main className={styles.main}>
      <header className={styles.head}>
        <h1 className={styles.title}>Modo repartidor</h1>
        <p className={styles.lead}>
          Lleva pedidos de tu colonia en bici, moto, diablito o auto. Tú aceptas las entregas que te convienen y cobras la tarifa completa: Bara Bara no cobra comisión por repartir.
        </p>
      </header>
      <CourierDashboard
        apiOrigin={publicApiOrigin()}
        verified={user.verificationStatus === 'VERIFIED'}
        initialCourier={courier.ok ? courier.data.courier : null}
        initialOpen={open.ok ? open.data.requests : []}
        initialMine={mine.ok ? mine.data : { active: [], recent: [] }}
        meId={user.id}
      />
    </main>
  );
}
