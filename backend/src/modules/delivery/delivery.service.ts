import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { CourierStatus, Delivery, DeliveryStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { publicOwner } from '../billing/billing.service';
import { ChatGateway } from '../chat/chat.gateway';
import { ChatService } from '../chat/chat.service';
import { distanceKm, snapToGrid } from '../geo/geo';
import type { CourierStatusDto, RequestDeliveryDto, TrackPingDto, UpsertCourierDto } from './dto/delivery.dto';

const ACTIVE: DeliveryStatus[] = ['REQUESTED', 'ASSIGNED', 'EN_ROUTE'];
/** Entregas en las que el repartidor ya está comprometido (una a la vez). */
const TAKEN: DeliveryStatus[] = ['ASSIGNED', 'EN_ROUTE'];
/** Puntos de recorrido guardados como máximo (a 1 cada 5 s, más de 2 horas). */
const MAX_TRACK = 1500;
/** Entre pings más seguidos que esto, se ignora el nuevo (el cliente ya limita a 5 s). */
const MIN_PING_MS = 2_500;
/** Saltos imposibles (más de 160 km/h) no suman distancia: GPS que brincó. */
const MAX_SPEED_KMH = 160;

const VEHICLE_LABEL = { BIKE: 'en bici', MOTO: 'en moto', ON_FOOT: 'a pie / diablito', CAR: 'en auto' } as const;
const mxn = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' });
const money = (n: number) => mxn.format(n).replace(/\.00$/, '');
const firstName = (name: string) => name.split(/\s+/)[0] || 'Vecino';

type Person = { id: string; displayName: string; avatarUrl: string | null };

/**
 * Entregas locales de tratos confirmados.
 *
 *   comprador o vendedor pide repartidor (REQUESTED) → un repartidor en línea cercano la acepta (ASSIGNED)
 *   → recoge y sale (EN_ROUTE, manda su posición cada ~5 s) → entrega (DELIVERED). Cancelar en cualquier
 *   punto activo detiene el rastreo.
 *
 * Privacidad:
 *  - Recogida y entrega son puntos de encuentro, no domicilios; antes de aceptar, el repartidor solo
 *    ve zonas aproximadas (~330 m).
 *  - La posición en vivo solo existe en EN_ROUTE y solo la reciben comprador, vendedor y repartidor.
 *    Al entregar o cancelar se borra el recorrido; queda solo la distancia total.
 * Cada cambio deja un aviso en el chat del trato y se emite en vivo (`delivery:update`, `delivery:track`).
 */
@Injectable()
export class DeliveryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly chat: ChatService,
    private readonly gateway: ChatGateway,
  ) {}

  // ───────────── Modo repartidor ─────────────

  async getCourier(userId: string) {
    const profile = await this.prisma.courierProfile.findUnique({ where: { userId } });
    return { courier: profile && this.courierOut(profile) };
  }

  async upsertCourier(userId: string, dto: UpsertCourierDto) {
    await this.assertVerified(userId);
    const data = {
      vehicle: dto.vehicle,
      zoneLat: dto.zoneLat,
      zoneLng: dto.zoneLng,
      zoneLabel: dto.zoneLabel ?? null,
      radiusKm: dto.radiusKm,
    };
    const profile = await this.prisma.courierProfile.upsert({
      where: { userId },
      create: { ...data, userId },
      update: data,
    });
    return { courier: this.courierOut(profile) };
  }

  async setCourierStatus(userId: string, { status }: CourierStatusDto) {
    const profile = await this.prisma.courierProfile.findUnique({ where: { userId } });
    if (!profile) throw new BadRequestException('Primero activa el modo repartidor');
    const busy = await this.prisma.delivery.count({ where: { courierId: userId, status: { in: TAKEN } } });
    if (busy && status !== 'BUSY') {
      throw new ConflictException('Tienes una entrega en curso: termínala o libérala antes de cambiar tu estado');
    }
    if (status === 'ONLINE') await this.assertVerified(userId);
    const updated = await this.prisma.courierProfile.update({ where: { userId }, data: { status } });
    return { courier: this.courierOut(updated) };
  }

  // ───────────── Pedir y consultar ─────────────

  async request(dealId: string, userId: string, dto: RequestDeliveryDto) {
    const deal = await this.prisma.deal.findUnique({
      where: { id: dealId },
      select: { id: true, conversationId: true, sellerId: true, buyerId: true, status: true },
    });
    if (!deal || (deal.sellerId !== userId && deal.buyerId !== userId)) throw new NotFoundException('Trato no encontrado');
    if (deal.status !== 'CONFIRMED') throw new BadRequestException('Primero confirmen el trato; luego pidan repartidor');
    if (distanceKm({ lat: dto.pickupLat, lng: dto.pickupLng }, { lat: dto.dropoffLat, lng: dto.dropoffLng }) > 40) {
      throw new BadRequestException('Las entregas son locales: la recogida y la entrega deben estar a menos de 40 km');
    }
    const open = await this.prisma.delivery.findFirst({ where: { dealId, status: { in: ACTIVE } }, select: { id: true } });
    if (open) throw new ConflictException('Este trato ya tiene una entrega en curso');

    const delivery = await this.prisma.delivery.create({
      data: {
        dealId,
        conversationId: deal.conversationId,
        requesterId: userId,
        sellerId: deal.sellerId,
        buyerId: deal.buyerId,
        fee: Math.round(dto.fee * 100) / 100,
        pickupLat: dto.pickupLat,
        pickupLng: dto.pickupLng,
        pickupLabel: dto.pickupLabel,
        dropoffLat: dto.dropoffLat,
        dropoffLng: dto.dropoffLng,
        dropoffLabel: dto.dropoffLabel,
        notes: dto.notes || null,
        track: [],
      },
    });
    await this.announce(
      delivery,
      userId,
      `${await this.nameOf(userId)} pidió un repartidor por ${money(delivery.fee)} (sin comisión de Bara Bara)`,
    );

    // Aviso a repartidores en línea cuya zona cubre la recogida (solo el id: la lista trae lo demás).
    const couriers = await this.prisma.courierProfile.findMany({
      where: { status: 'ONLINE', userId: { notIn: [deal.sellerId, deal.buyerId] }, user: publicOwner },
      select: { userId: true, zoneLat: true, zoneLng: true, radiusKm: true },
      take: 500,
    });
    const pickup = { lat: delivery.pickupLat, lng: delivery.pickupLng };
    const nearby = couriers.filter((c) => distanceKm({ lat: c.zoneLat, lng: c.zoneLng }, pickup) <= c.radiusKm);
    this.gateway.notify(nearby.map((c) => c.userId), 'delivery:open', { id: delivery.id });

    return this.view(delivery, userId);
  }

  /** Última entrega del trato (para el panel del chat). */
  async forDeal(dealId: string, userId: string) {
    const deal = await this.prisma.deal.findUnique({ where: { id: dealId }, select: { sellerId: true, buyerId: true } });
    if (!deal || (deal.sellerId !== userId && deal.buyerId !== userId)) throw new NotFoundException('Trato no encontrado');
    const delivery = await this.prisma.delivery.findFirst({ where: { dealId }, orderBy: { requestedAt: 'desc' } });
    return { delivery: delivery && (await this.view(delivery, userId)) };
  }

  async getOne(id: string, userId: string) {
    return this.view(await this.findForParty(id, userId), userId);
  }

  /** Solicitudes abiertas cerca de la zona del repartidor: solo zonas aproximadas. */
  async listOpen(userId: string) {
    const profile = await this.prisma.courierProfile.findUnique({ where: { userId } });
    if (!profile) return { requests: [], status: null };
    const zone = { lat: profile.zoneLat, lng: profile.zoneLng };
    const rows = await this.prisma.delivery.findMany({
      where: { status: 'REQUESTED', sellerId: { not: userId }, buyerId: { not: userId } },
      orderBy: { requestedAt: 'desc' },
      take: 200,
    });
    const titles = await this.itemTitles(rows.map((r) => r.dealId));
    const requests = rows
      .map((r) => {
        const pickupZone = { lat: snapToGrid(r.pickupLat), lng: snapToGrid(r.pickupLng) };
        const dropoffZone = { lat: snapToGrid(r.dropoffLat), lng: snapToGrid(r.dropoffLng) };
        return {
          id: r.id,
          fee: r.fee,
          itemTitle: titles.get(r.dealId)?.title ?? 'Pedido',
          kind: titles.get(r.dealId)?.kind ?? 'SALE',
          pickupZone,
          dropoffZone,
          fromYouKm: Math.round(distanceKm(zone, pickupZone) * 10) / 10,
          tripKm: Math.round(distanceKm(pickupZone, dropoffZone) * 10) / 10,
          requestedAt: r.requestedAt,
        };
      })
      .filter((r) => r.fromYouKm <= profile.radiusKm + 0.5)
      .sort((a, b) => a.fromYouKm - b.fromYouKm);
    return { requests, status: profile.status };
  }

  /** Entregas donde el vecino participa (como repartidor, comprador o vendedor): activas + últimas 10. */
  async listMine(userId: string) {
    const who: Prisma.DeliveryWhereInput = { OR: [{ courierId: userId }, { sellerId: userId }, { buyerId: userId }] };
    const [active, recent] = await Promise.all([
      this.prisma.delivery.findMany({ where: { ...who, status: { in: ACTIVE } }, orderBy: { requestedAt: 'desc' }, take: 20 }),
      this.prisma.delivery.findMany({
        where: { ...who, status: { in: ['DELIVERED', 'CANCELLED'] } },
        orderBy: { updatedAt: 'desc' },
        take: 10,
      }),
    ]);
    return {
      active: await Promise.all(active.map((d) => this.view(d, userId))),
      recent: await Promise.all(recent.map((d) => this.view(d, userId))),
    };
  }

  // ───────────── Ciclo del repartidor ─────────────

  async accept(id: string, userId: string) {
    const profile = await this.prisma.courierProfile.findUnique({ where: { userId } });
    if (!profile) throw new BadRequestException('Primero activa el modo repartidor');
    if (profile.status !== 'ONLINE') throw new BadRequestException('Ponte en línea para aceptar entregas');
    await this.assertVerified(userId);
    const busy = await this.prisma.delivery.count({ where: { courierId: userId, status: { in: TAKEN } } });
    if (busy) throw new ConflictException('Ya tienes una entrega en curso');

    const current = await this.prisma.delivery.findUnique({ where: { id } });
    if (!current || current.status !== 'REQUESTED') throw new ConflictException('Otra persona ya tomó esta entrega');
    if (current.sellerId === userId || current.buyerId === userId) {
      throw new ForbiddenException('No puedes repartir un trato tuyo');
    }

    const { count } = await this.prisma.delivery.updateMany({
      // El estado basta para que solo uno gane: en MongoDB un courierId nunca asignado no es null, está ausente.
      where: { id, status: 'REQUESTED' },
      data: { status: 'ASSIGNED', courierId: userId, assignedAt: new Date() },
    });
    if (!count) throw new ConflictException('Otra persona ya tomó esta entrega');
    await this.setCourierFlag(userId, 'BUSY');

    const delivery = await this.prisma.delivery.findUniqueOrThrow({ where: { id } });
    await this.announce(
      delivery,
      delivery.requesterId,
      `${await this.nameOf(userId)} (repartidor ${VEHICLE_LABEL[profile.vehicle]}) tomó la entrega por ${money(delivery.fee)}`,
    );
    return this.view(delivery, userId);
  }

  /** El repartidor la suelta antes de recoger: vuelve a quedar disponible para otros. */
  async release(id: string, userId: string) {
    const current = await this.findForParty(id, userId);
    if (current.courierId !== userId) throw new ForbiddenException('Solo el repartidor asignado puede soltarla');
    const { count } = await this.prisma.delivery.updateMany({
      where: { id, status: 'ASSIGNED', courierId: userId },
      data: { status: 'REQUESTED', courierId: null, assignedAt: null },
    });
    if (!count) throw new ConflictException('Ya no puedes soltarla: el pedido va en camino');
    await this.setCourierFlag(userId, 'ONLINE');
    const delivery = await this.prisma.delivery.findUniqueOrThrow({ where: { id } });
    await this.announce(delivery, delivery.requesterId, 'El repartidor soltó la entrega; está disponible para otro repartidor');
    return this.view(delivery, userId);
  }

  async pickup(id: string, userId: string) {
    const current = await this.findForParty(id, userId);
    if (current.courierId !== userId) throw new ForbiddenException('Solo el repartidor asignado lo marca');
    const { count } = await this.prisma.delivery.updateMany({
      where: { id, status: 'ASSIGNED', courierId: userId },
      data: { status: 'EN_ROUTE', pickedUpAt: new Date(), track: { set: [] }, distanceKm: 0 },
    });
    if (!count) throw new ConflictException('Esta entrega ya no está asignada');
    const delivery = await this.prisma.delivery.findUniqueOrThrow({ where: { id } });
    await this.announce(delivery, delivery.requesterId, 'El repartidor recogió el pedido y va en camino: puedes seguir el recorrido en vivo');
    return this.view(delivery, userId);
  }

  /** Posición en ruta. Solo en EN_ROUTE y solo del repartidor asignado. */
  async ping(id: string, userId: string, { lat, lng }: TrackPingDto) {
    const d = await this.prisma.delivery.findUnique({
      where: { id },
      select: { id: true, status: true, courierId: true, sellerId: true, buyerId: true, lastLat: true, lastLng: true, lastAt: true, distanceKm: true, track: true },
    });
    if (!d || d.courierId !== userId) throw new NotFoundException('Entrega no encontrada');
    if (d.status !== 'EN_ROUTE') throw new ConflictException('El rastreo solo funciona con el pedido en camino');

    const now = new Date();
    if (d.lastAt && now.getTime() - d.lastAt.getTime() < MIN_PING_MS) return { ok: true, skipped: true };

    let added = 0;
    if (d.lastLat != null && d.lastLng != null && d.lastAt) {
      const km = distanceKm({ lat: d.lastLat, lng: d.lastLng }, { lat, lng });
      const hours = (now.getTime() - d.lastAt.getTime()) / 3_600_000;
      if (hours > 0 && km / hours <= MAX_SPEED_KMH) added = km;
    }
    const point = { lat, lng, at: now };
    const distance = Math.round((d.distanceKm + added) * 1000) / 1000;
    const { count } = await this.prisma.delivery.updateMany({
      where: { id, status: 'EN_ROUTE', courierId: userId },
      data: {
        lastLat: lat,
        lastLng: lng,
        lastAt: now,
        distanceKm: distance,
        ...(d.track.length < MAX_TRACK && { track: { push: point } }),
      },
    });
    if (!count) throw new ConflictException('El rastreo ya terminó');

    this.gateway.notify([d.sellerId, d.buyerId, userId], 'delivery:track', {
      deliveryId: id,
      point: { lat, lng, at: now.toISOString() },
      distanceKm: distance,
    });
    return { ok: true };
  }

  /** Lo marca el repartidor (o el comprador al recibir). Detiene y borra el recorrido. */
  async deliver(id: string, userId: string) {
    const current = await this.findForParty(id, userId);
    if (current.courierId !== userId && current.buyerId !== userId) {
      throw new ForbiddenException('Lo marca el repartidor o quien recibe');
    }
    const { count } = await this.prisma.delivery.updateMany({
      where: { id, status: 'EN_ROUTE' },
      data: { status: 'DELIVERED', deliveredAt: new Date(), ...this.stopTracking() },
    });
    if (!count) throw new ConflictException('Solo se puede marcar como entregado un pedido en camino');
    if (current.courierId) await this.setCourierFlag(current.courierId, 'ONLINE');
    const delivery = await this.prisma.delivery.findUniqueOrThrow({ where: { id } });
    const actor = userId === current.courierId ? delivery.requesterId : userId;
    await this.announce(
      delivery,
      actor,
      `Pedido entregado${delivery.distanceKm >= 0.1 ? ` · recorrido de ${delivery.distanceKm.toFixed(1)} km` : ''}. Paguen la tarifa de ${money(delivery.fee)} directo al repartidor`,
    );
    return this.view(delivery, userId);
  }

  /** Comprador o vendedor cancelan; el repartidor también puede cancelar ya en camino (si algo sale mal). */
  async cancel(id: string, userId: string) {
    const current = await this.findForParty(id, userId);
    const isCourier = current.courierId === userId;
    if (isCourier && current.status === 'ASSIGNED') {
      throw new BadRequestException('Antes de recoger, suelta la entrega para que la tome alguien más');
    }
    const { count } = await this.prisma.delivery.updateMany({
      where: { id, status: { in: ACTIVE } },
      data: { status: 'CANCELLED', cancelledAt: new Date(), ...this.stopTracking() },
    });
    if (!count) throw new ConflictException('Esta entrega ya terminó');
    if (current.courierId) await this.setCourierFlag(current.courierId, 'ONLINE');
    const delivery = await this.prisma.delivery.findUniqueOrThrow({ where: { id } });
    await this.announce(
      delivery,
      isCourier ? delivery.requesterId : userId,
      isCourier ? 'El repartidor canceló la entrega en camino' : `${await this.nameOf(userId)} canceló la entrega`,
    );
    return this.view(delivery, userId);
  }

  // ───────────── Apoyo ─────────────

  private async nameOf(userId: string) {
    const u = await this.prisma.user.findUnique({ where: { id: userId }, select: { displayName: true } });
    return firstName(u?.displayName ?? '');
  }

  private stopTracking() {
    return { track: { set: [] }, lastLat: null, lastLng: null, lastAt: null };
  }

  /** Repartir requiere identidad verificada: lleva cosas de otros vecinos. */
  private async assertVerified(userId: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { verificationStatus: true } });
    if (user?.verificationStatus !== 'VERIFIED') {
      throw new ForbiddenException('Para repartir necesitas verificar tu identidad (Perfil → Verificar mi identidad)');
    }
  }

  /** Ocupado mientras tiene una entrega; al terminar vuelve a en línea (salvo que se haya desconectado). */
  private async setCourierFlag(userId: string, status: CourierStatus) {
    await this.prisma.courierProfile.updateMany({
      where: { userId, ...(status === 'ONLINE' && { status: 'BUSY' }) },
      data: { status },
    });
  }

  /** Mismo 404 si no existe o si no participa, para no revelar entregas ajenas. */
  private async findForParty(id: string, userId: string) {
    const d = await this.prisma.delivery.findUnique({ where: { id } });
    if (!d || (d.sellerId !== userId && d.buyerId !== userId && d.courierId !== userId)) {
      throw new NotFoundException('Entrega no encontrada');
    }
    return d;
  }

  private courierOut(p: { vehicle: string; status: string; zoneLat: number; zoneLng: number; zoneLabel: string | null; radiusKm: number }) {
    return { vehicle: p.vehicle, status: p.status, zoneLat: p.zoneLat, zoneLng: p.zoneLng, zoneLabel: p.zoneLabel, radiusKm: p.radiusKm };
  }

  private async itemTitles(dealIds: string[]) {
    const deals = await this.prisma.deal.findMany({
      where: { id: { in: [...new Set(dealIds)] } },
      select: { id: true, kind: true, listing: { select: { title: true } }, service: { select: { title: true } } },
    });
    return new Map(deals.map((d) => [d.id, { kind: d.kind, title: d.listing?.title ?? d.service?.title ?? 'Pedido' }]));
  }

  /** Vista para una de las partes. `role` decide qué botones ve. */
  private async view(d: Delivery, userId: string) {
    const ids = [d.sellerId, d.buyerId, ...(d.courierId ? [d.courierId] : [])];
    const [users, courier, titles] = await Promise.all([
      this.prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, displayName: true, avatarUrl: true } }),
      d.courierId ? this.prisma.courierProfile.findUnique({ where: { userId: d.courierId }, select: { vehicle: true } }) : null,
      this.itemTitles([d.dealId]),
    ]);
    const person = (id: string): Person => {
      const u = users.find((x) => x.id === id);
      return { id, displayName: u?.displayName ?? 'Vecino', avatarUrl: u?.avatarUrl ?? null };
    };
    const live = d.status === 'EN_ROUTE';
    return {
      id: d.id,
      dealId: d.dealId,
      conversationId: d.conversationId,
      status: d.status,
      fee: d.fee,
      itemTitle: titles.get(d.dealId)?.title ?? 'Pedido',
      kind: titles.get(d.dealId)?.kind ?? 'SALE',
      role: userId === d.courierId ? 'COURIER' : userId === d.sellerId ? 'SELLER' : 'BUYER',
      requesterId: d.requesterId,
      seller: person(d.sellerId),
      buyer: person(d.buyerId),
      courier: d.courierId ? { ...person(d.courierId), vehicle: courier?.vehicle ?? null } : null,
      pickup: { lat: d.pickupLat, lng: d.pickupLng, label: d.pickupLabel },
      dropoff: { lat: d.dropoffLat, lng: d.dropoffLng, label: d.dropoffLabel },
      notes: d.notes,
      track: live ? d.track.map((p) => ({ lat: p.lat, lng: p.lng, at: p.at.toISOString() })) : [],
      last: live && d.lastLat != null && d.lastLng != null && d.lastAt ? { lat: d.lastLat, lng: d.lastLng, at: d.lastAt.toISOString() } : null,
      distanceKm: d.distanceKm,
      requestedAt: d.requestedAt.toISOString(),
      assignedAt: d.assignedAt?.toISOString() ?? null,
      pickedUpAt: d.pickedUpAt?.toISOString() ?? null,
      deliveredAt: d.deliveredAt?.toISOString() ?? null,
      cancelledAt: d.cancelledAt?.toISOString() ?? null,
    };
  }

  /** Aviso en el chat del trato + actualización en vivo para comprador, vendedor y repartidor. */
  private async announce(d: Delivery, senderId: string, body: string) {
    const { message, recipientIds } = await this.chat.saveMessage(d.conversationId, senderId, body, {
      dealId: d.dealId,
      kind: 'DELIVERY',
    });
    this.gateway.notify(recipientIds, 'message:new', message);
    const everyone = [...new Set([d.sellerId, d.buyerId, ...(d.courierId ? [d.courierId] : [])])];
    // Sin `role` (depende de quién mira): cada cliente lo deduce con su propio id.
    const { role: _role, ...delivery } = await this.view(d, d.requesterId);
    this.gateway.notify(everyone, 'delivery:update', { delivery });
  }
}
