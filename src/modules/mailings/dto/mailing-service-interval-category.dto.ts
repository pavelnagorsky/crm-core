import { ApiProperty } from '@nestjs/swagger';
import { MailingServiceIntervalDto } from './mailing-service-interval.dto.js';

export class MailingServiceIntervalCategoryDto {
  @ApiProperty({ type: String, format: 'uuid', nullable: true, description: 'Null - without a category' })
  id: string | null;

  @ApiProperty({ type: String })
  name: string;

  @ApiProperty({ type: [MailingServiceIntervalDto] })
  services: MailingServiceIntervalDto[];
}
