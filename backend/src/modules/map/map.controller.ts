import { Controller, Get, Query } from '@nestjs/common';
import { MapQuery } from './map.query';
import { MapService } from './map.service';

/** Público: el mapa solo muestra lo que ya es público, en zonas aproximadas. */
@Controller('map')
export class MapController {
  constructor(private readonly map: MapService) {}

  @Get()
  find(@Query() query: MapQuery) {
    return this.map.find(query);
  }
}
