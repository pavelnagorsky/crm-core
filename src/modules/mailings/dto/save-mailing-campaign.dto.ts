import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsDateString,
  IsOptional,
  IsString,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { MailingCampaignFiltersDto } from './mailing-campaign-filters.dto.js';
import { MailingPromotionChoiceDto } from './mailing-promotion-choice.dto.js';

/** A one-off mailing to send now, plan, or change while it is planned. */
export class SaveMailingCampaignDto {
  @ApiProperty({ type: MailingCampaignFiltersDto })
  @ValidateNested()
  @Type(() => MailingCampaignFiltersDto)
  filters: MailingCampaignFiltersDto;

  @ApiProperty({ type: String, maxLength: 300, description: 'Checked as SMS texts of the MAILING_CAMPAIGN family' })
  @IsString()
  @MaxLength(300)
  text: string;

  @ApiProperty({ type: [MailingPromotionChoiceDto] })
  @IsArray()
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => MailingPromotionChoiceDto)
  promotions: MailingPromotionChoiceDto[];

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    description: 'Null - now. From 10 minutes to 30 days ahead, 9:00-21:00 by the zone of the first location the mailing goes from (the first brand location without a location filter)',
  })
  @IsOptional()
  @IsDateString()
  scheduledAt: string | null;
}
