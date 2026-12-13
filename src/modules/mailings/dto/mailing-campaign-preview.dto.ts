import { ApiProperty } from '@nestjs/swagger';
import { MailingLocationRecipientsDto } from './mailing-location-recipients.dto.js';
import { MailingSkipCountDto } from './mailing-skip-count.dto.js';

/** «Отправим 248 сообщений. Пропустим 57: ...», counted for now. */
export class MailingCampaignPreviewDto {
  @ApiProperty({ type: Number })
  recipients: number;

  @ApiProperty({ type: [MailingSkipCountDto], description: 'Only reasons with clients' })
  skipped: MailingSkipCountDto[];

  @ApiProperty({ type: [MailingLocationRecipientsDto] })
  byLocation: MailingLocationRecipientsDto[];
}
