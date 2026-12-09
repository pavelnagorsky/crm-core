import { ApiProperty } from '@nestjs/swagger';
import { ApiPrice } from '../../../shared/decorators/api-decimal.decorator.js';

/** What the client spent in one currency. */
export class ClientSpendDto {
  @ApiPrice({
    description:
      'Completed visits and sold products of the client, returns deducted. Certificates and abonements are not counted',
  })
  amount: string;

  @ApiProperty({ type: String, example: 'BYN' })
  currency: string;
}
