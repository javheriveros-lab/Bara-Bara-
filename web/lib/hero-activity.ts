import { isVerified, RENTAL_PERIOD_LABEL, type CardKind, type ListingItem, type PublicUser, type ServiceItem } from '@bara/shared';
import { apiFetch } from './api';
import { formatMoney, formatRelative } from './format';

/** Una publicación real tal como la pinta el cuadro "Actividad en tu colonia". */
export type ActivityItem = {
  id: string;
  href: string;
  kind: CardKind;
  title: string;
  /** Precio o condición: "$150 /día", "Busca: esmeriladora", "A cotizar". */
  detail: string;
  /** Referencia real de ubicación y tiempo: "Col. Roma · hace 2 h". */
  where: string;
  image: string | null;
  owner: { name: string; avatarUrl: string | null; verified: boolean };
};

/**
 * Qué muestra cada diapositiva. `focus` ordena por tipo (el primero manda) y el resto se rellena
 * con lo más nuevo, para no dejar huecos si un tipo todavía no tiene publicaciones.
 */
export type ActivityFocus = readonly CardKind[];

export type HeroActivity =
  | { state: 'ok'; colonia: string | null; slides: ActivityItem[][] }
  | { state: 'empty'; colonia: string | null }
  | { state: 'error' };

const PER_SLIDE = 3;

function detailOf(l: ListingItem): string {
  switch (l.type) {
    case 'SALE':
      return l.price != null ? formatMoney(l.price) : 'Precio a tratar';
    case 'RENT':
      return l.rentalRate != null
        ? `${formatMoney(l.rentalRate)} ${l.rentalPeriod ? RENTAL_PERIOD_LABEL[l.rentalPeriod].suffix : ''}`.trim()
        : 'Precio a tratar';
    case 'BARTER':
      return l.barterWants.length ? `Busca: ${l.barterWants.slice(0, 2).join(', ')}` : 'Escucha propuestas';
  }
}

const owner = (u: PublicUser): ActivityItem['owner'] => ({
  name: u.displayName,
  avatarUrl: u.avatarUrl,
  verified: isVerified(u),
});

const where = (neighborhood: string, at: string, now: Date) => `Col. ${neighborhood} · ${formatRelative(at, now)}`;

function fromListing(l: ListingItem, now: Date): ActivityItem & { at: string } {
  return {
    id: l.id,
    href: `/p/${l.id}`,
    kind: l.type,
    title: l.title,
    detail: detailOf(l),
    where: where(l.neighborhood, l.createdAt, now),
    image: l.images[0] ?? null,
    owner: owner(l.owner),
    at: l.createdAt,
  };
}

function fromService(s: ServiceItem, now: Date): ActivityItem & { at: string } {
  const price =
    s.pricingModel === 'QUOTE' || s.basePrice == null
      ? 'A cotizar'
      : `${formatMoney(s.basePrice)}${s.pricingModel === 'HOURLY' ? ' /hora' : ''}`;
  return {
    id: s.id,
    href: `/s/${s.id}`,
    kind: 'SERVICE',
    title: s.title,
    detail: price,
    where: where(s.neighborhood, s.createdAt, now),
    image: s.images?.[0] ?? null,
    owner: owner(s.provider),
    at: s.createdAt,
  };
}

async function load(neighborhood: string | null) {
  const q = neighborhood ? `&neighborhood=${encodeURIComponent(neighborhood)}` : '';
  const [listings, services] = await Promise.all([
    apiFetch<ListingItem[]>(`/listings?take=30${q}`),
    apiFetch<ServiceItem[]>(`/services?take=12${q}`),
  ]);
  if (!listings.ok || !services.ok) return null;
  const now = new Date();
  return [...listings.data.map((l) => fromListing(l, now)), ...services.data.map((s) => fromService(s, now))].sort(
    (a, b) => b.at.localeCompare(a.at),
  );
}

/**
 * Lee publicaciones reales de la API para el carrusel. Si la persona tiene colonia y ahí hay
 * actividad, se usa esa; si no, lo más nuevo de todas las colonias (y se dice así).
 */
export async function getHeroActivity(focus: readonly ActivityFocus[], colonia: string | null): Promise<HeroActivity> {
  let pool = colonia ? await load(colonia) : null;
  let shown = colonia;
  if (!pool || pool.length === 0) {
    pool = await load(null);
    shown = null;
  }
  if (!pool) return { state: 'error' };
  if (pool.length === 0) return { state: 'empty', colonia };

  const slides = focus.map((kinds) => {
    // Turnos por tipo (lo más nuevo de cada uno: renta, intercambio, venta…) y, si faltan,
    // se completa con lo más nuevo de cualquier tipo. `pool` ya viene del más nuevo al más viejo.
    const queues = kinds.map((k) => pool.filter((p) => p.kind === k));
    const picked: typeof pool = [];
    for (let round = 0; picked.length < PER_SLIDE && queues.some((q) => q.length > round); round++)
      for (const q of queues) if (q[round] && picked.length < PER_SLIDE) picked.push(q[round]);
    for (const p of pool) if (picked.length < PER_SLIDE && !picked.includes(p)) picked.push(p);
    return picked.map(({ at: _at, ...item }) => item);
  });

  return { state: 'ok', colonia: shown, slides };
}
