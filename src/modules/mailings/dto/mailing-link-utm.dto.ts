import { ApiProperty } from '@nestjs/swagger';

export class MailingLinkUtmDto {
  @ApiProperty({ type: String, example: 'klendo' })
  source: string;

  @ApiProperty({ type: String, example: 'sms' })
  medium: string;

  @ApiProperty({ type: String, example: 'repeat', description: 'repeat | lapsed | birthday | campaign-<id>' })
  campaign: string;
}
