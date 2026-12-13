import { ApiProperty } from '@nestjs/swagger';
import { PaginationResponseDto } from '../../../shared/dto/pagination-response.dto.js';
import { MailingCampaignDto } from './mailing-campaign.dto.js';

export class MailingCampaignSearchResponseDto extends PaginationResponseDto {
  @ApiProperty({ type: [MailingCampaignDto] })
  items: MailingCampaignDto[];

  constructor(items: MailingCampaignDto[], page: number, pageSize: number, total: number) {
    super(page, pageSize, total);
    this.items = items;
  }
}
