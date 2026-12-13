import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ValidateNested } from 'class-validator';
import { MailingCampaignFiltersDto } from './mailing-campaign-filters.dto.js';

export class MailingCampaignPreviewRequestDto {
  @ApiProperty({ type: MailingCampaignFiltersDto })
  @ValidateNested()
  @Type(() => MailingCampaignFiltersDto)
  filters: MailingCampaignFiltersDto;
}
