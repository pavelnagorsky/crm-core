import { ApiProperty } from '@nestjs/swagger';

/** The SMS of one event row: the switch and the text in effect. */
export class SmsEventNotificationDto {
  @ApiProperty({ type: Boolean })
  enabled: boolean;

  @ApiProperty({ type: String, description: 'With {variables}' })
  text: string;

  @ApiProperty({ type: Boolean, description: 'The text is the default one' })
  isDefault: boolean;
}
