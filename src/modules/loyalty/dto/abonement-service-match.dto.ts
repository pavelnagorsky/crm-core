import { ApiProperty } from '@nestjs/swagger';
import { AbonementServiceMatch } from '../interfaces/abonement-service-match.interface.js';
import { AbonementTemplateServiceDto } from './abonement-template-service.dto.js';

export class AbonementServiceMatchDto {
  @ApiProperty({ type: String, format: 'uuid' })
  serviceId: string;

  @ApiProperty({
    type: () => AbonementTemplateServiceDto,
    nullable: true,
    description:
      'ACTIVE service of the location with the same title (no case, no edge spaces).',
  })
  match: AbonementTemplateServiceDto | null;

  static fromMatch(match: AbonementServiceMatch): AbonementServiceMatchDto {
    const dto = new AbonementServiceMatchDto();
    dto.serviceId = match.serviceId;
    dto.match = match.match
      ? AbonementTemplateServiceDto.fromService(match.match)
      : null;
    return dto;
  }
}
