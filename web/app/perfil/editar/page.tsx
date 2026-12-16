import type { Metadata } from 'next';
import Link from 'next/link';
import { requireUser } from '@/lib/session';
import styles from '../perfil.module.css';
import { PasswordForm, PayoutForm, ProfileForm } from './ProfileForms';

export const metadata: Metadata = { title: 'Editar perfil · Bara Bara' };

export default async function EditarPerfilPage() {
  const user = await requireUser('/perfil/editar');

  return (
    <main className={styles.main}>
      <Link href="/perfil" className={styles.back}>
        ← Mi perfil
      </Link>
      <section className={styles.card} aria-labelledby="perfil-datos">
        <h1 id="perfil-datos" className={styles.sectionTitle}>
          Tus datos
        </h1>
        <ProfileForm displayName={user.displayName} neighborhood={user.neighborhood ?? ''} />
      </section>
      <section id="cobros" className={`${styles.card} ${styles.cardGap}`} aria-labelledby="perfil-cobros">
        <h2 id="perfil-cobros" className={styles.sectionTitle}>
          Cuenta para recibir pagos
        </h2>
        <p className={styles.intro}>
          En Bara Bara todos los pagos son por transferencia SPEI: no se acepta efectivo. Para vender, rentar o
          ofrecer un servicio necesitas tu CLABE. Solo la ve quien confirma un trato contigo.
        </p>
        <PayoutForm clabe={user.payoutClabe ?? ''} beneficiary={user.payoutBeneficiary ?? ''} />
      </section>
      <section className={`${styles.card} ${styles.cardGap}`} aria-labelledby="perfil-pass">
        <h2 id="perfil-pass" className={styles.sectionTitle}>
          Contraseña
        </h2>
        <PasswordForm />
      </section>
    </main>
  );
}
