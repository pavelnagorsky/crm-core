import { ApiProperty } from '@nestjs/swagger';
import { MailingCampaignStatus } from '@prisma/client';
import { MailingCampaignFiltersDto } from './mailing-campaign-filters.dto.js';
import { MailingPromotionChoiceDto } from './mailing-promotion-choice.dto.js';
import { MailingStatsDto } from './mailing-stats.dto.js';

export class MailingCampaignDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id: string;

  @ApiProperty({ enum: MailingCampaignStatus, enumName: 'MailingCampaignStatus' })
  status: MailingCampaignStatus;

  @ApiProperty({ type: String })
  text: string;

  @ApiProperty({ type: MailingCampaignFiltersDto })
  filters: MailingCampaignFiltersDto;

  @ApiProperty({ type: [MailingPromotionChoiceDto] })
  promotions: MailingPromotionChoiceDto[];

  @ApiProperty({ type: String })
  authorName: string;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  scheduledAt: string | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  sentAt: string | null;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt: string;

  @ApiProperty({ type: String, example: 'Location "Center" · last visit before 01.09' })
  audience: string;

  @ApiProperty({ type: MailingStatsDto, nullable: true, description: 'Null for SCHEDULED and CANCELLED' })
  stats: MailingStatsDto | null;
}
