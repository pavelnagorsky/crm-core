import { ApiProperty } from '@nestjs/swagger';
import { MAILING_SEND_TIME } from '../constants/mailing.constants.js';

export class MailingSettingsDto {
  @ApiProperty({ type: Number, minimum: 1, maximum: 30, description: 'A client gets a mailing message at most once in this many days' })
  frequencyDays: number;

  @ApiProperty({ type: String, example: MAILING_SEND_TIME, description: 'Scenario messages go out at this time of the sending location' })
  sendTime: string;

  static of(frequencyDays: number): MailingSettingsDto {
    return { frequencyDays, sendTime: MAILING_SEND_TIME };
  }
}
