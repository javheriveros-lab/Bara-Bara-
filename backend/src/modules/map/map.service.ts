import { Injectable } from '@nestjs/common';
import { ListingStatus, Prisma, ServiceStatus } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { publicOwner } from '../billing/billing.service';
import { COLONIA_CENTERS, jitter, type LatLng, normalizeColonia } from '../geo/geo';
import type { MapKind, MapQuery } from './map.query';

/** Máximo de figuras por respuesta: más no aporta y congela los celulares modestos. */
const MAX_ITEMS = 300;
const MAX_COURIERS = 60;
/** Cuántas publicaciones sin punto propio se revisan (se ubican en el centro de su colonia). */
const MAX_LEGACY = 400;
const CENTERS_TTL_MS = 5 * 60_000;

const mxn = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 0 });
const PERIOD_SUFFIX = { HOUR: ' /hora', DAY: ' /día', WEEK: ' /semana' } as const;

const unset = (field: 'approxLat') => ({ OR: [{ [field]: null }, { [field]: { isSet: false } }] });

type MapItemOut = {
  id: string;
  kind: MapKind;
  title: string;
  priceLabel: string;
  wants: string[];
  neighborhood: string;
  href: string;
  lat: number;
  lng: number;
  image: string | null;
  approxFromColonia: boolean;
};

/**
 * Figuras del mapa. Solo datos públicos y zonas aproximadas: las publicaciones ya están encajadas
 * a ~330 m y además se desplazan dentro de su celda; los repartidores aparecen en el centro de su zona
 * (nunca su posición real) y solo si están en línea.
 */
@Injectable()
export class MapService {
  private centers: { at: number; byColonia: Map<string, LatLng> } | null = null;

  constructor(private readonly prisma: PrismaService) {}

  async find(q: MapQuery) {
    const kinds = new Set<MapKind>(q.kinds?.length ? q.kinds : ['SALE', 'RENT', 'BARTER', 'SERVICE']);
    const listingTypes = (['SALE', 'RENT', 'BARTER'] as const).filter((k) => kinds.has(k));
    const box = { lat: { gte: Math.min(q.s, q.n), lte: Math.max(q.s, q.n) }, lng: { gte: Math.min(q.w, q.e), lte: Math.max(q.w, q.e) } };
    const inBox = (p: LatLng) => p.lat >= box.lat.gte && p.lat <= box.lat.lte && p.lng >= box.lng.gte && p.lng <= box.lng.lte;

    const listingWhere: Prisma.ListingWhereInput = { status: ListingStatus.ACTIVE, owner: publicOwner, type: { in: [...listingTypes] } };
    const serviceWhere: Prisma.ServiceWhereInput = { status: ServiceStatus.ACTIVE, provider: publicOwner };
    const listingSelect = {
      id: true, type: true, title: true, price: true, rentalRate: true, rentalPeriod: true, barterWants: true,
      neighborhood: true, images: true, approxLat: true, approxLng: true,
    } satisfies Prisma.ListingSelect;
    const serviceSelect = {
      id: true, title: true, pricingModel: true, basePrice: true, neighborhood: true, images: true, approxLat: true, approxLng: true,
    } satisfies Prisma.ServiceSelect;
    const placed = { approxLat: box.lat, approxLng: box.lng };

    const [listings, legacyListings, services, legacyServices, couriers] = await Promise.all([
      listingTypes.length
        ? this.prisma.listing.findMany({ where: { ...listingWhere, ...placed }, select: listingSelect, orderBy: { createdAt: 'desc' }, take: MAX_ITEMS })
        : [],
      listingTypes.length
        ? this.prisma.listing.findMany({ where: { ...listingWhere, ...unset('approxLat') }, select: listingSelect, orderBy: { createdAt: 'desc' }, take: MAX_LEGACY })
        : [],
      kinds.has('SERVICE')
        ? this.prisma.service.findMany({ where: { ...serviceWhere, ...placed }, select: serviceSelect, orderBy: { createdAt: 'desc' }, take: MAX_ITEMS })
        : [],
      kinds.has('SERVICE')
        ? this.prisma.service.findMany({ where: { ...serviceWhere, ...unset('approxLat') }, select: serviceSelect, orderBy: { createdAt: 'desc' }, take: MAX_LEGACY })
        : [],
      q.couriers
        ? this.prisma.courierProfile.findMany({
            where: { status: 'ONLINE', zoneLat: box.lat, zoneLng: box.lng, user: publicOwner },
            select: { id: true, vehicle: true, zoneLat: true, zoneLng: true, zoneLabel: true, radiusKm: true, user: { select: { displayName: true } } },
            orderBy: { updatedAt: 'desc' },
            take: MAX_COURIERS,
          })
        : [],
    ]);

    const centers = await this.coloniaCenters();
    const locate = (row: { id: string; neighborhood: string; approxLat: number | null; approxLng: number | null }) => {
      if (row.approxLat != null && row.approxLng != null) return { point: jitter({ lat: row.approxLat, lng: row.approxLng }, row.id), legacy: false };
      const center = centers.get(normalizeColonia(row.neighborhood));
      // Sin zona conocida no se dibuja: mejor ausente que en un lugar inventado.
      return center ? { point: jitter(center, row.id), legacy: true } : null;
    };

    const items: MapItemOut[] = [];
    for (const l of [...listings, ...legacyListings]) {
      const at = locate(l);
      if (!at || !inBox(at.point)) continue;
      items.push({
        id: l.id,
        kind: l.type,
        title: l.title,
        priceLabel:
          l.type === 'SALE' && l.price != null
            ? mxn.format(l.price)
            : l.type === 'RENT' && l.rentalRate != null
              ? `${mxn.format(l.rentalRate)}${l.rentalPeriod ? PERIOD_SUFFIX[l.rentalPeriod] : ''}`
              : 'Intercambio',
        wants: l.type === 'BARTER' ? l.barterWants.slice(0, 4) : [],
        neighborhood: l.neighborhood,
        href: `/p/${l.id}`,
        lat: at.point.lat,
        lng: at.point.lng,
        image: l.images[0] ?? null,
        approxFromColonia: at.legacy,
      });
    }
    for (const s of [...services, ...legacyServices]) {
      const at = locate(s);
      if (!at || !inBox(at.point)) continue;
      items.push({
        id: s.id,
        kind: 'SERVICE',
        title: s.title,
        priceLabel:
          s.pricingModel === 'QUOTE' || s.basePrice == null
            ? 'A cotizar'
            : `${mxn.format(s.basePrice)}${s.pricingModel === 'HOURLY' ? ' /hora' : ''}`,
        wants: [],
        neighborhood: s.neighborhood,
        href: `/s/${s.id}`,
        lat: at.point.lat,
        lng: at.point.lng,
        image: s.images[0] ?? null,
        approxFromColonia: at.legacy,
      });
    }

    return {
      items: items.slice(0, MAX_ITEMS),
      truncated: items.length > MAX_ITEMS || listings.length === MAX_ITEMS || services.length === MAX_ITEMS,
      couriers: couriers.map((c) => {
        const p = jitter({ lat: c.zoneLat, lng: c.zoneLng }, c.id);
        return {
          id: c.id,
          vehicle: c.vehicle,
          firstName: c.user.displayName.split(/\s+/)[0] ?? 'Vecino',
          zoneLabel: c.zoneLabel,
          radiusKm: c.radiusKm,
          lat: p.lat,
          lng: p.lng,
        };
      }),
    };
  }

  /**
   * Centro de cada colonia: tabla fija + promedio de las publicaciones que ya tienen punto en ella
   * (lo aprendido manda sobre la tabla). Se recalcula cada 5 minutos.
   */
  private async coloniaCenters(): Promise<Map<string, LatLng>> {
    if (this.centers && Date.now() - this.centers.at < CENTERS_TTL_MS) return this.centers.byColonia;
    const where = { approxLat: { not: null }, approxLng: { not: null } };
    const select = { neighborhood: true, approxLat: true, approxLng: true } as const;
    const [l, s] = await Promise.all([
      this.prisma.listing.findMany({ where, select, take: 3000, orderBy: { createdAt: 'desc' } }),
      this.prisma.service.findMany({ where, select, take: 3000, orderBy: { createdAt: 'desc' } }),
    ]);
    const sums = new Map<string, { lat: number; lng: number; n: number }>();
    for (const r of [...l, ...s]) {
      if (r.approxLat == null || r.approxLng == null) continue;
      const key = normalizeColonia(r.neighborhood);
      const acc = sums.get(key) ?? { lat: 0, lng: 0, n: 0 };
      acc.lat += r.approxLat;
      acc.lng += r.approxLng;
      acc.n += 1;
      sums.set(key, acc);
    }
    const byColonia = new Map<string, LatLng>(Object.entries(COLONIA_CENTERS));
    for (const [key, acc] of sums) byColonia.set(key, { lat: acc.lat / acc.n, lng: acc.lng / acc.n });
    this.centers = { at: Date.now(), byColonia };
    return byColonia;
  }
}
