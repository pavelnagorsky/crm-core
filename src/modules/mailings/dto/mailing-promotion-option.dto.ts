import { ApiProperty } from '@nestjs/swagger';
import { MailingPromotionStatus } from '../enums/mailing-promotion-status.enum.js';

export class MailingPromotionOptionDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id: string;

  @ApiProperty({ type: String, format: 'uuid' })
  locationId: string;

  @ApiProperty({ type: String })
  name: string;

  @ApiProperty({ type: String, nullable: true })
  publicName: string | null;

  @ApiProperty({ type: String, nullable: true })
  promoCode: string | null;

  @ApiProperty({ type: Boolean, description: 'For birthday clients' })
  birthday: boolean;

  @ApiProperty({ enum: MailingPromotionStatus, enumName: 'MailingPromotionStatus' })
  status: MailingPromotionStatus;
}
