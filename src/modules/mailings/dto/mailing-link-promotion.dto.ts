import { ApiProperty } from '@nestjs/swagger';

export class MailingLinkPromotionDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id: string;

  @ApiProperty({ type: String, nullable: true, description: 'The promo code for `&code=`' })
  code: string | null;
}
