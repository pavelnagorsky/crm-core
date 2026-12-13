import { ApiProperty } from '@nestjs/swagger';
import { BonusSpendScope } from '@prisma/client';
import { BonusPaymentUnavailableReason } from '../../enums/bonus-payment-unavailable-reason.enum.js';
import { BonusPaymentInfo } from '../../interfaces/bonus-payment-info.interface.js';

/** The bonus line of the payment window (docs/loyalty-stage2-api.md, section 6). */
export class BonusPaymentInfoDto {
  @ApiProperty({ description: 'Bonuses can pay this visit or sale now.' })
  available: boolean;

  @ApiProperty({
    enum: BonusPaymentUnavailableReason,
    enumName: 'BonusPaymentUnavailableReason',
    nullable: true,
    description:
      'Why not, in check order: PROGRAM_DISABLED, NO_CLIENT, NO_BALANCE, NO_ELIGIBLE_ITEMS (no lines bonuses may pay under spendScope); null when available.',
  })
  reason: BonusPaymentUnavailableReason | null;

  @ApiProperty({ description: 'Whole bonuses of the client; 0 without a client or an account.' })
  balance: number;

  @ApiProperty({
    description:
      'min(balance, floor(eligible lines after discounts × maxPaymentPercent / 100)), certificates aside; 0 when not available. The window fills min(maxAmount, amount due - certificates).',
  })
  maxAmount: number;

  @ApiProperty({ description: '1-100 from the program; 0 when it was never set up.' })
  maxPaymentPercent: number;

  @ApiProperty({
    enum: BonusSpendScope,
    enumName: 'BonusSpendScope',
    description: 'What bonuses pay: SERVICES shows «Бонусами оплачиваются только услуги».',
  })
  spendScope: BonusSpendScope;

  static from(info: BonusPaymentInfo): BonusPaymentInfoDto {
    return Object.assign(new BonusPaymentInfoDto(), info);
  }
}
