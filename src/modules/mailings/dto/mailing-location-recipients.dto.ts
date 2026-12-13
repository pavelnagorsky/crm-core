import { ApiProperty } from '@nestjs/swagger';

export class MailingLocationRecipientsDto {
  @ApiProperty({ type: String, format: 'uuid' })
  locationId: string;

  @ApiProperty({ type: Number })
  recipients: number;
}
