import { ApiProperty } from '@nestjs/swagger';

export class MailingDefaultTextsDto {
  @ApiProperty({ type: String })
  REPEAT: string;

  @ApiProperty({ type: String })
  LAPSED: string;

  @ApiProperty({ type: String })
  BIRTHDAY: string;

  @ApiProperty({ type: String, description: 'The start of a one-off mailing text' })
  CAMPAIGN: string;
}
