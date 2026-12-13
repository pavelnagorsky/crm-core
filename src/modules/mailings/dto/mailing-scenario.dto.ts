import { ApiProperty } from '@nestjs/swagger';
import { MailingScenarioType } from '@prisma/client';
import { MailingPromotionChoiceDto } from './mailing-promotion-choice.dto.js';
import { MailingStatsDto } from './mailing-stats.dto.js';

export class MailingScenarioDto {
  @ApiProperty({ enum: MailingScenarioType, enumName: 'MailingScenarioType' })
  type: MailingScenarioType;

  @ApiProperty({ type: Boolean })
  enabled: boolean;

  @ApiProperty({ type: String, format: 'date-time', nullable: true, description: 'The last switch-on: occasions before its day do not fire' })
  enabledAt: string | null;

  @ApiProperty({ type: String, nullable: true, description: 'Null - the default text (defaults[type])' })
  text: string | null;

  @ApiProperty({ type: Number, nullable: true, description: 'LAPSED 14..365, BIRTHDAY 0..14, REPEAT null' })
  days: number | null;

  @ApiProperty({ type: [String], description: 'Locations of the brand; empty - all' })
  locationIds: string[];

  @ApiProperty({ type: [MailingPromotionChoiceDto] })
  promotions: MailingPromotionChoiceDto[];

  @ApiProperty({ type: MailingStatsDto, description: 'The last 30 days' })
  stats: MailingStatsDto;
}
