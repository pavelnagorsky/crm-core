import { ApiProperty } from '@nestjs/swagger';

/** The SMS of one event row: the switch and the text in effect. */
export class SmsEventNotificationDto {
  @ApiProperty({ type: Boolean })
  enabled: boolean;

  @ApiProperty({
    type: Boolean,
    nullable: true,
    description:
      'The bot of the salon tells it, in place of the SMS; null: this event has no switch for Telegram',
  })
  telegram: boolean | null;

  @ApiProperty({ type: String, description: 'With {variables}' })
  text: string;

  @ApiProperty({ type: Boolean, description: 'The text is the default one' })
  isDefault: boolean;
}
