import { Transform, Type } from 'class-transformer';
import { IsArray, IsBoolean, IsIn, IsNumber, IsOptional, Max, Min } from 'class-validator';

const KINDS = ['SALE', 'RENT', 'BARTER', 'SERVICE'] as const;
export type MapKind = (typeof KINDS)[number];

/** `GET /map?w=&s=&e=&n=&kinds=SALE,RENT&couriers=true`: caja visible del mapa. */
export class MapQuery {
  @Type(() => Number)
  @Min(-180)
  @Max(180)
  @IsNumber()
  w: number;

  @Type(() => Number)
  @Min(-90)
  @Max(90)
  @IsNumber()
  s: number;

  @Type(() => Number)
  @Min(-180)
  @Max(180)
  @IsNumber()
  e: number;

  @Type(() => Number)
  @Min(-90)
  @Max(90)
  @IsNumber()
  n: number;

  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.split(',').filter(Boolean) : value))
  @IsArray()
  @IsIn(KINDS, { each: true })
  kinds?: MapKind[];

  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true' || value === '1')
  @IsBoolean()
  couriers?: boolean;
}
