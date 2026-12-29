import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Deal, DealKind, Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { BillingService } from '../billing/billing.service';
import { addDays, COMMISSION_DUE_DAYS, splitAmount } from '../billing/commission';
import { ChatGateway } from '../chat/chat.gateway';
import { ChatService } from '../chat/chat.service';
import type { ProposeDealDto } from './dto/propose-deal.dto';

const mxn = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' });
const money = (n: number) => mxn.format(n).replace(/\.00$/, '');

/** Venta e intercambio: el objeto cambia de dueño, así que solo admite un trato. Renta y servicios, varios. */
const isOneTime = (kind: DealKind) => kind === 'SALE' || kind === 'BARTER';
/** Intentos ante un choque de escritura en MongoDB (dos vecinos confirmando a la vez). */
const MAX_TX_ATTEMPTS = 4;

/** Trato tal como lo ven los vecinos: sin quién lo canceló desde admin ni el motivo interno. */
const publicDeal = ({ cancelledById: _by, cancelNote: _note, ...deal }: Deal) => deal;

/**
 * Registro de tratos en la negociación:
 *   vendedor/prestador propone el precio final → comprador confirma (o cualquiera cancela).
 * Confirmar crea la comisión pendiente del vendedor (5%; 0% en trueque; en renta solo sobre la tarifa).
 * Venta e intercambio admiten un solo trato: confirmar aparta la publicación en la misma transacción.
 * Un trato confirmado solo lo cancela un admin tras revisarlo (`cancelByAdmin`).
 * Cada paso deja un aviso en el chat y se emite en vivo (`message:new` + `deal:update`).
 */
@Injectable()
export class DealsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly chat: ChatService,
    private readonly gateway: ChatGateway,
    private readonly billing: BillingService,
  ) {}

  /** Último trato de la conversación (propuesto, cerrado o cancelado). */
  async current(conversationId: string, userId: string) {
    await this.chat.assertParticipant(conversationId, userId);
    const deal = await this.prisma.deal.findFirst({ where: { conversationId }, orderBy: { proposedAt: 'desc' } });
    return { deal: deal && publicDeal(deal) };
  }

  async propose(conversationId: string, userId: string, dto: ProposeDealDto) {
    await this.chat.assertParticipant(conversationId, userId);
    const conversation = await this.prisma.conversation.findUniqueOrThrow({
      where: { id: conversationId },
      include: {
        listing: { select: { id: true, type: true, ownerId: true, status: true, deposit: true } },
        service: { select: { id: true, providerId: true, status: true } },
        participants: { select: { userId: true } },
      },
    });
    const { listing, service } = conversation;
    if (!listing && !service) throw new BadRequestException('La publicación ya no existe');

    const sellerId = listing?.ownerId ?? service!.providerId;
    if (sellerId !== userId) {
      throw new ForbiddenException('Solo quien publica puede proponer cerrar el trato');
    }
    if ((listing?.status ?? service!.status) === 'CLOSED') {
      throw new BadRequestException('La publicación ya está cerrada');
    }
    const buyerId = conversation.participants.find((p) => p.userId !== sellerId)?.userId;
    if (!buyerId) throw new BadRequestException('La conversación no tiene con quién cerrar');

    const kind: DealKind = listing ? listing.type : 'SERVICE';
    if (listing && isOneTime(kind) && listing.status !== 'ACTIVE') {
      throw new ConflictException('Esta publicación no está activa. Para registrar otro trato, primero debe volver a estar disponible.');
    }
    if (kind !== 'BARTER' && dto.amount === undefined) {
      const message = 'Escribe el precio que acordaron';
      throw new BadRequestException({ statusCode: 400, error: 'Bad Request', message: [message], fields: { amount: message } });
    }

    const open = await this.prisma.deal.findFirst({ where: { conversationId, status: 'PROPOSED' }, select: { id: true } });
    if (open) throw new ConflictException('Ya hay una propuesta esperando respuesta');

    const split = splitAmount(kind, kind === 'BARTER' ? 0 : dto.amount!);
    const rentalDeposit = kind === 'RENT' ? (listing?.deposit ?? null) : null;
    const deal = await this.prisma.deal.create({
      data: {
        conversationId,
        listingId: listing?.id,
        serviceId: service?.id,
        sellerId,
        buyerId,
        kind,
        amount: split.amount,
        rentalDeposit,
        commissionRate: split.rate,
        commission: split.commission,
      },
    });

    const body =
      kind === 'BARTER'
        ? 'Propuso cerrar el intercambio'
        : kind === 'RENT'
          ? `Propuso cerrar la renta en ${money(split.amount)}${rentalDeposit ? ` + fianza de ${money(rentalDeposit)} (se devuelve)` : ''}`
          : `Propuso cerrar el trato en ${money(split.amount)}`;
    await this.announce(deal, userId, body);
    return publicDeal(deal);
  }

  async confirm(dealId: string, userId: string) {
    const deal = await this.findForParticipant(dealId, userId);
    if (deal.buyerId !== userId) throw new ForbiddenException('Solo la otra parte puede confirmar el trato');

    const now = new Date();
    const owes = deal.commission > 0;
    // Todo o nada: si el objeto ya no está disponible, el trato no se confirma ni genera comisión.
    await this.runTransaction(async (tx) => {
      const { count } = await tx.deal.updateMany({
        where: { id: dealId, status: 'PROPOSED' },
        data: {
          status: 'CONFIRMED',
          confirmedAt: now,
          commissionStatus: owes ? 'PENDING' : 'NONE',
          dueAt: owes ? addDays(now, COMMISSION_DUE_DAYS) : null,
        },
      });
      if (!count) throw new ConflictException('Esta propuesta ya no está vigente');

      // Venta e intercambio: solo gana quien aparta la publicación. Renta y servicios siguen disponibles.
      if (isOneTime(deal.kind)) {
        const reserved = deal.listingId
          ? await tx.listing.updateMany({ where: { id: deal.listingId, status: 'ACTIVE' }, data: { status: 'RESERVED' } })
          : { count: 0 };
        if (!reserved.count) throw new ConflictException('Esta publicación ya no está disponible');
      }
    });

    const confirmed = await this.prisma.deal.findUniqueOrThrow({ where: { id: dealId } });
    await this.announce(
      confirmed,
      userId,
      deal.kind === 'BARTER' ? 'Confirmó el intercambio' : `Confirmó el trato por ${money(deal.amount)}`,
    );
    return publicDeal(confirmed);
  }

  async cancel(dealId: string, userId: string) {
    const deal = await this.findForParticipant(dealId, userId);
    const { count } = await this.prisma.deal.updateMany({
      where: { id: dealId, status: 'PROPOSED' },
      data: { status: 'CANCELLED', cancelledAt: new Date() },
    });
    if (!count) throw new ConflictException('Esta propuesta ya no está vigente');

    const cancelled = await this.prisma.deal.findUniqueOrThrow({ where: { id: dealId } });
    await this.announce(cancelled, userId, userId === deal.sellerId ? 'Retiró la propuesta' : 'Rechazó la propuesta');
    return publicDeal(cancelled);
  }

  // ─────────────── Revisión (admin) ───────────────

  /** Tratos confirmados con comisión por cobrar, los más recientes primero. `q`: título, nombre o correo. */
  async listPendingCommissions(q?: string) {
    const text = q ? { contains: q, mode: 'insensitive' as const } : undefined;
    const person = text && { OR: [{ displayName: text }, { email: text }] };
    const select = { id: true, displayName: true, email: true };
    const deals = await this.prisma.deal.findMany({
      where: {
        status: 'CONFIRMED',
        commissionStatus: 'PENDING',
        ...(text && {
          OR: [{ listing: { is: { title: text } } }, { service: { is: { title: text } } }, { seller: { is: person } }, { buyer: { is: person } }],
        }),
      },
      include: {
        listing: { select: { title: true } },
        service: { select: { title: true } },
        seller: { select },
        buyer: { select },
      },
      orderBy: { confirmedAt: 'desc' },
      take: 50,
    });
    return deals.map((d) => ({
      id: d.id,
      kind: d.kind,
      amount: d.amount,
      commission: d.commission,
      confirmedAt: d.confirmedAt,
      dueAt: d.dueAt,
      itemTitle: d.listing?.title ?? d.service?.title ?? 'Publicación eliminada',
      seller: d.seller,
      buyer: d.buyer,
    }));
  }

  /**
   * Un trato confirmado que se cayó sin pago ni entrega: lo cancela un admin tras revisarlo con las dos partes.
   * Quita la comisión, anula la referencia SPEI abierta que la incluía y recalcula el bloqueo del vendedor.
   * No aplica si la comisión ya se pagó, tiene comprobante en revisión o hay una entrega en curso.
   */
  async cancelByAdmin(dealId: string, adminId: string, note: string) {
    const deal = await this.prisma.deal.findUnique({ where: { id: dealId } });
    if (!deal) throw new NotFoundException('Trato no encontrado');

    await this.runTransaction(async (tx) => {
      const delivering = await tx.delivery.count({
        where: { dealId, status: { in: ['REQUESTED', 'ASSIGNED', 'EN_ROUTE'] } },
      });
      if (delivering) throw new ConflictException('Este trato tiene una entrega en curso. Primero hay que cancelarla.');

      const inReview = await tx.commissionPayment.count({ where: { dealIds: { has: dealId }, status: 'PROOF_SUBMITTED' } });
      if (inReview) {
        throw new ConflictException('Esta comisión tiene un comprobante en revisión. Resuélvelo primero en "Comprobantes de pago".');
      }

      const { count } = await tx.deal.updateMany({
        where: { id: dealId, status: 'CONFIRMED', commissionStatus: 'PENDING' },
        data: { status: 'CANCELLED', commissionStatus: 'NONE', cancelledAt: new Date(), cancelledById: adminId, cancelNote: note },
      });
      if (!count) throw new ConflictException('Este trato ya no tiene una comisión pendiente que cancelar');

      // El monto de la referencia ya no corresponde: el vendedor genera otra si debe más comisiones.
      await tx.commissionPayment.updateMany({
        where: { dealIds: { has: dealId }, status: 'PENDING' },
        data: { status: 'CANCELLED' },
      });

      // Queda en pausa, no a la venta: el dueño decide si la reactiva desde "Mis publicaciones".
      if (deal.listingId && isOneTime(deal.kind)) {
        const other = await tx.deal.count({ where: { listingId: deal.listingId, status: 'CONFIRMED', id: { not: dealId } } });
        if (!other) {
          await tx.listing.updateMany({ where: { id: deal.listingId, status: 'RESERVED' }, data: { status: 'PAUSED' } });
        }
      }
    });

    await this.billing.refreshStanding(deal.sellerId);
    const cancelled = await this.prisma.deal.findUniqueOrThrow({ where: { id: dealId } });
    await this.announce(cancelled, deal.sellerId, 'Se canceló este trato y su comisión, después de revisarlo.', 'SYSTEM');
    return { ok: true };
  }

  /** Datos SPEI del vendedor, solo para el comprador de un trato confirmado con dinero de por medio. */
  async payTo(dealId: string, userId: string) {
    const deal = await this.prisma.deal.findUnique({
      where: { id: dealId },
      select: { buyerId: true, sellerId: true, status: true, kind: true },
    });
    if (!deal || (deal.buyerId !== userId && deal.sellerId !== userId)) throw new NotFoundException('Trato no encontrado');
    if (deal.buyerId !== userId) throw new ForbiddenException('Solo quien paga ve estos datos');
    if (deal.status !== 'CONFIRMED' || deal.kind === 'BARTER') return { payTo: null };
    const seller = await this.prisma.user.findUnique({
      where: { id: deal.sellerId },
      select: { payoutClabe: true, payoutBeneficiary: true },
    });
    if (!seller?.payoutClabe || !seller.payoutBeneficiary) return { payTo: null };
    return { payTo: { clabe: seller.payoutClabe, beneficiary: seller.payoutBeneficiary } };
  }

  /** Transacción con reintento: si MongoDB aborta por choque (P2034), se vuelve a evaluar con el estado nuevo. */
  private async runTransaction(work: (tx: Prisma.TransactionClient) => Promise<void>) {
    for (let attempt = 1; ; attempt++) {
      try {
        return await this.prisma.$transaction(work);
      } catch (e) {
        if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2034')) throw e;
        if (attempt === MAX_TX_ATTEMPTS) throw new ConflictException('Alguien más está cerrando este trato. Intenta de nuevo.');
        await new Promise((r) => setTimeout(r, 40 * attempt + Math.random() * 40));
      }
    }
  }

  /** Mismo 404 si no existe o si no participa, para no revelar tratos ajenos. */
  private async findForParticipant(dealId: string, userId: string) {
    const deal = await this.prisma.deal.findUnique({ where: { id: dealId } });
    if (!deal || (deal.sellerId !== userId && deal.buyerId !== userId)) {
      throw new NotFoundException('Trato no encontrado');
    }
    return deal;
  }

  /** Aviso en el historial + actualización en vivo para las dos partes. */
  private async announce(deal: Deal, actorId: string, body: string, kind: 'DEAL' | 'SYSTEM' = 'DEAL') {
    const { message, recipientIds } = await this.chat.saveMessage(deal.conversationId, actorId, body, {
      dealId: deal.id,
      kind,
    });
    this.gateway.notify(recipientIds, 'message:new', message);
    this.gateway.notify(recipientIds, 'deal:update', { conversationId: deal.conversationId, deal: publicDeal(deal) });
  }
}
