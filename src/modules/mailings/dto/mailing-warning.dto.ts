import { ApiProperty } from '@nestjs/swagger';
import { MailingScenarioType } from '@prisma/client';
import { MailingWarningKind } from '../enums/mailing-warning-kind.enum.js';

export class MailingWarningDto {
  @ApiProperty({ enum: MailingWarningKind, enumName: 'MailingWarningKind' })
  kind: MailingWarningKind;

  @ApiProperty({ type: String, format: 'uuid' })
  locationId: string;

  @ApiProperty({ type: String })
  locationName: string;

  @ApiProperty({ enum: MailingScenarioType, enumName: 'MailingScenarioType', nullable: true, description: 'PROMOTION_ENDED: whose choice it is' })
  scenario: MailingScenarioType | null;

  @ApiProperty({ type: String, nullable: true })
  promotionName: string | null;

  @ApiProperty({ type: Number, description: 'NO_*: clients skipped for this reason at the location in 30 days' })
  skipped30d: number;
}
