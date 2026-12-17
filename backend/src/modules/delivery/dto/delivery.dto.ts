import { CourierStatus, CourierVehicle } from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import { IsEnum, IsInt, IsNumber, IsOptional, IsString, Length, Max, Min } from 'class-validator';
import { NoProhibitedContent } from '../../../common/moderation/no-prohibited-content.decorator';
import { ApproxCoordinate } from '../../../common/validation/approx-point';
import { trim } from '../../../common/validation/transforms';
import { MX_BOUNDS } from '../../geo/geo';

/** Coordenada exacta (punto de encuentro o posición en ruta): solo la ven las partes de la entrega. */
function Coordinate(axis: 'lat' | 'lng') {
  const [min, max] = axis === 'lat' ? [MX_BOUNDS.minLat, MX_BOUNDS.maxLat] : [MX_BOUNDS.minLng, MX_BOUNDS.maxLng];
  return (target: object, key: string) => {
    Type(() => Number)(target, key);
    Min(min, { message: 'La ubicación debe estar en México' })(target, key);
    Max(max, { message: 'La ubicación debe estar en México' })(target, key);
    IsNumber({ allowNaN: false, allowInfinity: false }, { message: 'Ubicación inválida' })(target, key);
  };
}

/** `PUT /couriers/me`: activar o editar el modo repartidor. */
export class UpsertCourierDto {
  @IsEnum(CourierVehicle, { message: 'Elige cómo repartes: bici, moto, diablito / a pie o auto' })
  vehicle: CourierVehicle;

  /** Centro de la zona donde reparte (no su casa). Se guarda encajado a ~330 m. */
  @ApproxCoordinate('lat', { required: true })
  zoneLat: number;

  @ApproxCoordinate('lng', { required: true })
  zoneLng: number;

  @IsOptional()
  @NoProhibitedContent()
  @Transform(trim)
  @IsString()
  @Length(2, 60)
  zoneLabel?: string;

  @Type(() => Number)
  @Min(1)
  @Max(15)
  @IsInt({ message: 'El radio va de 1 a 15 km' })
  radiusKm: number;
}

/** `PATCH /couriers/me/status`. */
export class CourierStatusDto {
  @IsEnum(CourierStatus)
  status: CourierStatus;
}

/** `POST /deals/:id/delivery`: pedir repartidor para un trato confirmado. */
export class RequestDeliveryDto {
  @Coordinate('lat')
  pickupLat: number;

  @Coordinate('lng')
  pickupLng: number;

  /** Punto de encuentro público ("Afuera del metro Portales"), nunca un domicilio. */
  @NoProhibitedContent()
  @Transform(trim)
  @IsString()
  @Length(3, 80, { message: 'Describe el punto de recogida en 3 a 80 caracteres' })
  pickupLabel: string;

  @Coordinate('lat')
  dropoffLat: number;

  @Coordinate('lng')
  dropoffLng: number;

  @NoProhibitedContent()
  @Transform(trim)
  @IsString()
  @Length(3, 80, { message: 'Describe el punto de entrega en 3 a 80 caracteres' })
  dropoffLabel: string;

  /** Tarifa que se ofrece al repartidor (MXN). Bara Bara no cobra comisión por la entrega. */
  @Type(() => Number)
  @Min(10, { message: 'La tarifa mínima es de $10' })
  @Max(5000, { message: 'La tarifa máxima es de $5,000' })
  @IsNumber({ maxDecimalPlaces: 2, allowNaN: false, allowInfinity: false }, { message: 'Tarifa inválida' })
  fee: number;

  @IsOptional()
  @NoProhibitedContent()
  @Transform(trim)
  @IsString()
  @Length(0, 200)
  notes?: string;
}

/** `POST /deliveries/:id/ping`: posición del repartidor mientras va en camino. */
export class TrackPingDto {
  @Coordinate('lat')
  lat: number;

  @Coordinate('lng')
  lng: number;
}
