import { ApiProperty } from '@nestjs/swagger';

/** The card a payment came from. */
export class PaymentCardDto {
  @ApiProperty({ type: String, nullable: true, example: 'visa' })
  brand: string | null;

  @ApiProperty({ example: '1097' })
  last4: string;
}
