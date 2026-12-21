import { ApiProperty } from '@nestjs/swagger';
import { LoyaltyAccountStatus } from '@prisma/client';
import { SoldAbonement } from '../../loyalty/interfaces/sold-abonement.interface.js';

/** The abonement an ABONEMENT line sold. */
export class OrderItemAbonementDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id: string;

  @ApiProperty({ type: Number, example: 12 })
  serialNumber: number;

  @ApiProperty({ type: String, example: 'Back massage ×10' })
  name: string;

  @ApiProperty({
    enum: LoyaltyAccountStatus,
    enumName: 'LoyaltyAccountStatus',
    description:
      'VOIDED: returned or voided with the sale; the refund action is gone',
  })
  status: LoyaltyAccountStatus;

  static from(abonement: SoldAbonement): OrderItemAbonementDto {
    return Object.assign(new OrderItemAbonementDto(), {
      id: abonement.id,
      serialNumber: abonement.serialNumber,
      name: abonement.name,
      status: abonement.status,
    });
  }
}
