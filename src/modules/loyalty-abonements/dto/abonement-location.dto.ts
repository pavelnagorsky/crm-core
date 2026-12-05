import { ApiProperty } from '@nestjs/swagger';
import { AbonementRefDto } from './abonement-ref.dto.js';
import { AbonementServiceRefDto } from './abonement-service-ref.dto.js';

/** A location where the abonement works now: its master levels and services. */
export class AbonementLocationDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id: string;

  @ApiProperty({ type: String })
  name: string;

  @ApiProperty({ type: () => AbonementRefDto, isArray: true })
  levels: AbonementRefDto[];

  @ApiProperty({ type: () => AbonementServiceRefDto, isArray: true })
  services: AbonementServiceRefDto[];
}
