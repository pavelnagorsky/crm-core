import { ApiProperty } from '@nestjs/swagger';
import { MailingServiceIntervalCategoryDto } from './mailing-service-interval-category.dto.js';

export class MailingServiceIntervalsDto {
  @ApiProperty({ type: [MailingServiceIntervalCategoryDto], description: 'Catalog order' })
  categories: MailingServiceIntervalCategoryDto[];
}
