import { ApiProperty } from '@nestjs/swagger';
import { BonusSummary } from '../interfaces/bonus-summary.interface.js';
import { BonusAmountClientsDto } from './bonus-amount-clients.dto.js';
import { BonusAmountPaymentsDto } from './bonus-amount-payments.dto.js';

/** The four cards of the «Бонусы» tab (docs/loyalty-stage2-api.md, section 10). */
export class BonusSummaryDto {
  @ApiProperty({ type: () => BonusAmountClientsDto, description: 'Now: the sum of positive balances and their clients.' })
  outstanding: BonusAmountClientsDto;

  @ApiProperty({ type: Number, description: 'EARN + WELCOME + REFERRAL + GRANT net in the period.' })
  earned: number;

  @ApiProperty({ type: () => BonusAmountPaymentsDto, description: 'REDEEM - REDEEM_REVERSAL - REFUND in the period.' })
  spent: BonusAmountPaymentsDto;

  @ApiProperty({ type: () => BonusAmountClientsDto, description: 'EXPIRE in the period.' })
  expired: BonusAmountClientsDto;

  static from(summary: BonusSummary): BonusSummaryDto {
    return { ...summary };
  }
}
