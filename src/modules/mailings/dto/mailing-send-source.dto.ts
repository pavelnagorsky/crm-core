import { ApiProperty } from '@nestjs/swagger';
import { MailingScenarioType } from '@prisma/client';

/** A scenario message has `scenario`; a one-off mailing message has `campaignId` and `text`. */
export class MailingSendSourceDto {
  @ApiProperty({ enum: MailingScenarioType, enumName: 'MailingScenarioType', required: false })
  scenario?: MailingScenarioType;

  @ApiProperty({ type: String, format: 'uuid', required: false })
  campaignId?: string;

  @ApiProperty({ type: String, required: false })
  text?: string;
}
