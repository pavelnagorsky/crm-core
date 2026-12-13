import { ApiProperty } from '@nestjs/swagger';
import { IsUUID } from 'class-validator';

/** The promotion a mailing link of the location carries. */
export class MailingPromotionChoiceDto {
  @ApiProperty({ type: String, format: 'uuid' })
  @IsUUID()
  locationId: string;

  @ApiProperty({ type: String, format: 'uuid' })
  @IsUUID()
  priceRuleId: string;
}
