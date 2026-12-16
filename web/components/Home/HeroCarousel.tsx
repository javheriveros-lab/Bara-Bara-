'use client';

import { CARD_KIND_LABEL, type CardKind } from '@bara/shared';
import Image from 'next/image';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState, useTransition } from 'react';
import type { ActivityItem, HeroActivity } from '@/lib/hero-activity';
import { ChevronIcon, ShieldCheckIcon } from '../icons';
import { HERO_SLIDES as SLIDES, type HeroSlide } from './hero-slides';
import styles from './Home.module.css';

const AUTOPLAY_MS = 6500;

const KIND_TAG: Record<CardKind, string> = {
  RENT: 'Renta',
  BARTER: 'Intercambio',
  SALE: 'Venta',
  SERVICE: 'Servicios',
};

/**
 * Carrusel principal. Cada diapositiva: leyenda a la izquierda, cuadro "Actividad en tu colonia"
 * con publicaciones reales de la API y un retrato neón distinto por diapositiva.
 * Base: scroll-snap nativo (funciona sin JS y con el dedo). Con JS: flechas, puntos y avance
 * automático que se pausa al pasar el cursor, al enfocar, con la pestaña oculta o con
 * "reducir movimiento".
 *
 * `activity` en null = la portada todavía la está cargando (esqueleto).
 */
export function HeroCarousel({ activity }: { activity: HeroActivity | null }) {
  const track = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  const paused = useRef(false);

  const go = useCallback((i: number) => {
    const el = track.current;
    if (!el) return;
    const n = (i + SLIDES.length) % SLIDES.length;
    el.scrollTo({ left: n * el.clientWidth, behavior: 'smooth' });
  }, []);

  // Punto activo según la posición del scroll (también al deslizar con el dedo).
  useEffect(() => {
    const el = track.current;
    if (!el) return;
    const onScroll = () => setIndex(Math.round(el.scrollLeft / el.clientWidth));
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => el.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const id = window.setInterval(() => {
      if (!paused.current && document.visibilityState === 'visible') go(index + 1);
    }, AUTOPLAY_MS);
    return () => window.clearInterval(id);
  }, [index, go]);

  const pause = (v: boolean) => () => {
    paused.current = v;
  };

  return (
    <section
      className={styles.hero}
      aria-roledescription="carrusel"
      aria-label="Destacados"
      onPointerEnter={pause(true)}
      onPointerLeave={pause(false)}
      onFocus={pause(true)}
      onBlur={pause(false)}
    >
      <div ref={track} className={styles.heroTrack}>
        {SLIDES.map((s, i) => (
          <article
            key={s.title}
            className={styles.slide}
            data-tone={s.tone}
            aria-roledescription="diapositiva"
            aria-label={`${i + 1} de ${SLIDES.length}`}
            inert={i !== index ? true : undefined}
          >
            <div className={styles.slideInner}>
              <div className={styles.slideCopy}>
                <h2 className={styles.slideTitle}>{s.title}</h2>
                <p className={styles.slideText}>{s.text}</p>
                <Link href={s.cta.href} className={styles.slideCta}>
                  {s.cta.label}
                </Link>
                {/* Sello de confianza: va con la leyenda para no saturar el retrato. */}
                <p className={styles.badgeSafe}>
                  <span className={styles.badgeCheck} aria-hidden>
                    <ShieldCheckIcon size={14} />
                  </span>
                  Quedan en un lugar público
                </p>
              </div>
              <HeroStage slide={s} activity={activity} slideIndex={i} eager={i === 0} />
            </div>
          </article>
        ))}
      </div>

      <button type="button" className={`${styles.heroArrow} ${styles.heroPrev}`} onClick={() => go(index - 1)} aria-label="Anterior">
        <ChevronIcon size={22} direction="left" />
      </button>
      <button type="button" className={`${styles.heroArrow} ${styles.heroNext}`} onClick={() => go(index + 1)} aria-label="Siguiente">
        <ChevronIcon size={22} direction="right" />
      </button>

      <div className={styles.dots}>
        {SLIDES.map((s, i) => (
          <button
            key={s.title}
            type="button"
            className={styles.dot}
            data-active={i === index ? '' : undefined}
            aria-label={`Ir a la diapositiva ${i + 1}`}
            aria-current={i === index ? 'true' : undefined}
            onClick={() => go(i)}
          />
        ))}
      </div>
    </section>
  );
}

/** Zona derecha: cuadro de actividad + retrato con halo, puntos e insignia del 0%. */
function HeroStage({
  slide,
  activity,
  slideIndex,
  eager,
}: {
  slide: HeroSlide;
  activity: HeroActivity | null;
  slideIndex: number;
  eager: boolean;
}) {
  const p = slide.portrait.src;
  const b = slide.band;
  return (
    <div className={styles.stage}>
      <figure className={styles.portrait}>
        <span className={styles.halo} aria-hidden />
        {/* Celular: foto completa en franja horizontal. Escritorio: recorte de collage.
            Las fotos son ambientación (el contenido real está en el cuadro de actividad), por eso alt="". */}
        <picture>
          <source
            media="(max-width: 860px)"
            srcSet={`/hero/${b}-480.webp 480w, /hero/${b}-960.webp 960w`}
            sizes="100vw"
            width={960}
            height={540}
          />
          <img
            src={`/hero/${p}-720.webp`}
            srcSet={`/hero/${p}-360.webp 360w, /hero/${p}-720.webp 720w`}
            sizes="250px"
            alt=""
            width={720}
            height={960}
            className={styles.portraitImg}
            loading={eager ? 'eager' : 'lazy'}
            fetchPriority={eager ? 'high' : undefined}
            decoding="async"
          />
        </picture>
        <span className={styles.portraitDots} aria-hidden />
        <p className={styles.badgeZero}>
          <strong>0%</strong> comisión en intercambios
        </p>
      </figure>

      <ActivityCard activity={activity} items={activity?.state === 'ok' ? activity.slides[slideIndex] : undefined} eager={eager} />

    </div>
  );
}

function ActivityCard({
  activity,
  items,
  eager,
}: {
  activity: HeroActivity | null;
  items: ActivityItem[] | undefined;
  eager: boolean;
}) {
  const place =
    activity && activity.state !== 'error' && activity.colonia ? `Colonia ${activity.colonia}` : 'Todas las colonias';

  return (
    <section className={styles.activity} aria-label="Actividad en tu colonia">
      <h3 className={styles.activityTitle}>Actividad en tu colonia</h3>
      {activity?.state === 'error' ? (
        <ActivityOffline />
      ) : (
        <>
          <p className={styles.activityLive}>
            <span className={styles.liveDot} aria-hidden />
            <span className={styles.liveLabel}>En vivo</span> · {place}
          </p>
          {activity === null ? (
            <ul className={styles.activityList} aria-busy="true" aria-label="Cargando actividad">
              {[0, 1, 2].map((k) => (
                <li key={k} className={`${styles.activityItem} ${styles.activitySkeleton}`} />
              ))}
            </ul>
          ) : activity.state === 'empty' || !items?.length ? (
            <div className={styles.activityEmpty}>
              <p>Todavía no hay publicaciones por aquí.</p>
              <p className={styles.activityEmptyHint}>Sé la primera persona de tu colonia en publicar.</p>
              <Link href="/publicar" className={styles.activityAction}>
                Publicar gratis
              </Link>
            </div>
          ) : (
            <>
              <ul className={styles.activityList}>
                {items.map((it) => (
                  <li key={it.id}>
                    <Link href={it.href} className={styles.activityItem}>
                      <span className={styles.activityThumb}>
                        {it.image ? (
                          <Image src={it.image} alt="" width={112} height={112} sizes="56px" priority={eager} />
                        ) : (
                          <span className={styles.activityThumbEmpty} aria-hidden>
                            {it.title.charAt(0).toUpperCase()}
                          </span>
                        )}
                      </span>
                      <span className={styles.activityBody}>
                        <span className={styles.kindTag} data-kind={it.kind} title={CARD_KIND_LABEL[it.kind]}>
                          {KIND_TAG[it.kind]}
                        </span>
                        <span className={styles.activityName}>{it.title}</span>
                        <span className={styles.activityMeta}>
                          {it.detail} · {it.where}
                        </span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
              <Neighbors items={items} />
            </>
          )}
        </>
      )}
    </section>
  );
}

/** Pie con los vecinos reales detrás de las publicaciones mostradas. */
function Neighbors({ items }: { items: ActivityItem[] }) {
  const people = [...new Map(items.map((i) => [i.owner.name, i.owner])).values()].slice(0, 3);
  const allVerified = people.every((p) => p.verified);
  return (
    <div className={styles.neighbors}>
      <span className={styles.avatars} aria-hidden>
        {people.map((p) =>
          p.avatarUrl ? (
            <Image key={p.name} src={p.avatarUrl} alt="" width={56} height={56} sizes="28px" className={styles.avatar} />
          ) : (
            <span key={p.name} className={`${styles.avatar} ${styles.avatarInitial}`}>
              {p.name.charAt(0).toUpperCase()}
            </span>
          ),
        )}
      </span>
      <span>{allVerified ? 'Vecinos verificados,' : 'Vecinos de tu comunidad,'} sin intermediarios</span>
    </div>
  );
}

function ActivityOffline() {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <div className={styles.activityEmpty} role="status">
      <p>No pudimos conectar con tu colonia.</p>
      <p className={styles.activityEmptyHint}>Revisa tu conexión e inténtalo otra vez.</p>
      <button type="button" className={styles.activityAction} onClick={() => start(() => router.refresh())} disabled={pending}>
        {pending ? 'Conectando…' : 'Reintentar'}
      </button>
    </div>
  );
}
