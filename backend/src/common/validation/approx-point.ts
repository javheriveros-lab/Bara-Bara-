import { applyDecorators } from '@nestjs/common';
import { Transform } from 'class-transformer';
import { IsDefined, IsNumber, IsOptional, Max, Min } from 'class-validator';
import { MX_BOUNDS, snapToGrid } from '../../modules/geo/geo';

/**
 * Coordenada de una zona aproximada. Se valida dentro de México y se guarda ya encajada en la
 * cuadrícula de ~330 m: el punto exacto que tocó el vecino nunca llega a la base de datos.
 * (class-transformer corre antes que class-validator; encajar no saca el valor del rango.)
 */
export function ApproxCoordinate(axis: 'lat' | 'lng', { required = false } = {}) {
  const [min, max] = axis === 'lat' ? [MX_BOUNDS.minLat, MX_BOUNDS.maxLat] : [MX_BOUNDS.minLng, MX_BOUNDS.maxLng];
  return applyDecorators(
    required ? IsDefined({ message: 'Elige la zona en el mapa' }) : IsOptional(),
    Transform(({ value }) => {
      const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
      return typeof n === 'number' && Number.isFinite(n) ? snapToGrid(n) : value;
    }),
    Min(min, { message: 'La ubicación debe estar en México' }),
    Max(max, { message: 'La ubicación debe estar en México' }),
    IsNumber({ allowNaN: false, allowInfinity: false }, { message: 'Ubicación inválida' }),
  );
}
