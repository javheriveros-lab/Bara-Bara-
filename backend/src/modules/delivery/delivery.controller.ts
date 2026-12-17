import { Body, Controller, Get, HttpCode, HttpStatus, Param, Patch, Post, Put, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ParseObjectIdPipe } from '../../common/validation/parse-object-id.pipe';
import { CurrentUser } from '../auth/current-user.decorator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import type { AuthUser } from '../auth/jwt-payload';
import { DeliveryService } from './delivery.service';
import { CourierStatusDto, RequestDeliveryDto, TrackPingDto, UpsertCourierDto } from './dto/delivery.dto';

@Controller()
@UseGuards(JwtAuthGuard)
export class DeliveryController {
  constructor(private readonly delivery: DeliveryService) {}

  // ── Modo repartidor ──

  @Get('couriers/me')
  courier(@CurrentUser() user: AuthUser) {
    return this.delivery.getCourier(user.id);
  }

  @Put('couriers/me')
  upsertCourier(@CurrentUser() user: AuthUser, @Body() dto: UpsertCourierDto) {
    return this.delivery.upsertCourier(user.id, dto);
  }

  @Patch('couriers/me/status')
  courierStatus(@CurrentUser() user: AuthUser, @Body() dto: CourierStatusDto) {
    return this.delivery.setCourierStatus(user.id, dto);
  }

  // ── Pedir y consultar ──

  @Post('deals/:id/delivery')
  request(@CurrentUser() user: AuthUser, @Param('id', ParseObjectIdPipe) id: string, @Body() dto: RequestDeliveryDto) {
    return this.delivery.request(id, user.id, dto);
  }

  @Get('deals/:id/delivery')
  forDeal(@CurrentUser() user: AuthUser, @Param('id', ParseObjectIdPipe) id: string) {
    return this.delivery.forDeal(id, user.id);
  }

  @Get('deliveries/open')
  open(@CurrentUser() user: AuthUser) {
    return this.delivery.listOpen(user.id);
  }

  @Get('deliveries/mine')
  mine(@CurrentUser() user: AuthUser) {
    return this.delivery.listMine(user.id);
  }

  @Get('deliveries/:id')
  one(@CurrentUser() user: AuthUser, @Param('id', ParseObjectIdPipe) id: string) {
    return this.delivery.getOne(id, user.id);
  }

  // ── Ciclo del repartidor ──

  @Post('deliveries/:id/accept')
  @HttpCode(HttpStatus.OK)
  accept(@CurrentUser() user: AuthUser, @Param('id', ParseObjectIdPipe) id: string) {
    return this.delivery.accept(id, user.id);
  }

  @Post('deliveries/:id/release')
  @HttpCode(HttpStatus.OK)
  release(@CurrentUser() user: AuthUser, @Param('id', ParseObjectIdPipe) id: string) {
    return this.delivery.release(id, user.id);
  }

  @Post('deliveries/:id/pickup')
  @HttpCode(HttpStatus.OK)
  pickup(@CurrentUser() user: AuthUser, @Param('id', ParseObjectIdPipe) id: string) {
    return this.delivery.pickup(id, user.id);
  }

  /** Posición en ruta: el cliente manda como mucho 1 cada 5 s; el límite deja margen a reintentos. */
  @Post('deliveries/:id/ping')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 40, ttl: 60_000 } })
  ping(@CurrentUser() user: AuthUser, @Param('id', ParseObjectIdPipe) id: string, @Body() dto: TrackPingDto) {
    return this.delivery.ping(id, user.id, dto);
  }

  @Post('deliveries/:id/deliver')
  @HttpCode(HttpStatus.OK)
  deliver(@CurrentUser() user: AuthUser, @Param('id', ParseObjectIdPipe) id: string) {
    return this.delivery.deliver(id, user.id);
  }

  @Post('deliveries/:id/cancel')
  @HttpCode(HttpStatus.OK)
  cancel(@CurrentUser() user: AuthUser, @Param('id', ParseObjectIdPipe) id: string) {
    return this.delivery.cancel(id, user.id);
  }
}
