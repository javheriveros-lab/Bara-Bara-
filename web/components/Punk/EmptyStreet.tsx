import Link from 'next/link';
import { SignalIcon } from './SignalIcon';
import styles from './Punk.module.css';

/**
 * Sin resultados en esta sección: el mismo cartel urbano, con invitación a publicar.
 * No dice "sin señal": eso es solo para cuando la API no responde (SignalLost).
 */
export function EmptyStreet({ section, searched = false }: { section?: string; searched?: boolean }) {
  return (
    <section className={styles.panel}>
      <span className={styles.tag}>{section ? `${section} · vacío` : 'Sin publicaciones'}</span>
      <SignalIcon />
      <p className={styles.panelText}>
        {searched ? 'No encontramos nada con esa búsqueda.' : 'Todavía no hay publicaciones por aquí.'}
      </p>
      <p className={styles.panelMeta}>
        {searched ? 'Prueba con otra palabra, o publica tú lo que buscas' : 'Sé la primera persona en publicar aquí'}
      </p>
      <Link href="/publicar" className={styles.stampButton}>
        Publicar
      </Link>
    </section>
  );
}
