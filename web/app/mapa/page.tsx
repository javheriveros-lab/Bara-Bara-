import type { Metadata } from 'next';
import Link from 'next/link';
import { MapExplorer } from '@/components/Map/MapExplorer';
import { getCurrentUser } from '@/lib/session';
import styles from './mapa.module.css';

export const metadata: Metadata = {
  title: 'Mapa de tu colonia · Bara Bara',
  description: 'Ventas, rentas, intercambios, chambas y repartidores cerca de ti, en un mapa 3D. Zonas aproximadas: nunca domicilios.',
};

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/** `/mapa?lat=19.37&lng=-99.14&z=15`: enlace a una zona (sin datos personales). */
function readView(sp: Record<string, string | string[] | undefined>) {
  const num = (k: string) => (typeof sp[k] === 'string' ? Number(sp[k]) : NaN);
  const [lat, lng, z] = [num('lat'), num('lng'), num('z')];
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return { lat, lng, zoom: Number.isFinite(z) ? Math.min(18, Math.max(10, z)) : 15 };
}

export default async function MapaPage({ searchParams }: { searchParams: SearchParams }) {
  const [user, sp] = await Promise.all([getCurrentUser(), searchParams]);
  return (
    <main className={styles.main}>
      <header className={styles.head}>
        <div>
          <h1 className={styles.title}>Mapa de tu colonia</h1>
          <p className={styles.lead}>
            Toca una figura para ver qué ofrecen. Cada figura marca una zona aproximada de unos 300 m, nunca un domicilio.
          </p>
        </div>
        <Link href="/repartidor" className={styles.courierLink}>
          Modo repartidor
        </Link>
      </header>
      <MapExplorer signedIn={!!user} initialView={readView(sp)} />
    </main>
  );
}
