import { ApiProperty } from '@nestjs/swagger';
import { ApiPrice } from '../../../shared/decorators/api-decimal.decorator.js';
import { AbonementTemplateServiceDto } from './abonement-template-service.dto.js';

export class AbonementTemplateLineDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id: string;

  @ApiProperty({ type: String, description: 'SHARED: the template name.' })
  title: string;

  @ApiProperty({
    type: Number,
    nullable: true,
    description: 'PER_SERVICE only.',
  })
  visits: number | null;

  @ApiPrice({
    description:
      'Price of one visit: at the sale location for the new sale form, else by the first service of the line.',
  })
  visitPrice: string;

  @ApiProperty({ type: () => AbonementTemplateServiceDto, isArray: true })
  services: AbonementTemplateServiceDto[];
}
