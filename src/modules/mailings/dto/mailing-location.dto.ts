import { ApiProperty } from '@nestjs/swagger';

export class MailingLocationDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id: string;

  @ApiProperty({ type: String })
  name: string;

  @ApiProperty({ type: String })
  timezone: string;

  @ApiProperty({ type: String })
  currency: string;

  @ApiProperty({ type: Boolean, description: 'An ACTIVE SMS connection with a sender name' })
  smsReady: boolean;

  @ApiProperty({ type: Boolean, description: 'A published booking page' })
  bookingPage: boolean;
}
