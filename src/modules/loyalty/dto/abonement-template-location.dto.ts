import { ApiProperty } from '@nestjs/swagger';
import { AbonementTemplateLevelDto } from './abonement-template-level.dto.js';

/** A location where the abonement works: a location of the composition services. */
export class AbonementTemplateLocationDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id: string;

  @ApiProperty({ type: String })
  name: string;

  @ApiProperty({ type: () => AbonementTemplateLevelDto, isArray: true })
  levels: AbonementTemplateLevelDto[];
}
