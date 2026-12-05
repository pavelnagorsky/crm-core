import { ApiProperty } from '@nestjs/swagger';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { AbonementSummaryView } from '../interfaces/abonement-summary-view.interface.js';
import { AbonementSummaryActiveDto } from './abonement-summary-active.dto.js';
import { AbonementSummaryExpiringDto } from './abonement-summary-expiring.dto.js';
import { AbonementSummaryFrozenDto } from './abonement-summary-frozen.dto.js';
import { AbonementSummaryOutstandingDto } from './abonement-summary-outstanding.dto.js';

/** The four cards of the «Абонементы» tab, as of now. */
export class AbonementSummaryDto {
  @ApiProperty({ type: String, example: 'BYN' })
  currency: string;

  @ApiProperty({ type: () => AbonementSummaryOutstandingDto })
  outstanding: AbonementSummaryOutstandingDto;

  @ApiProperty({ type: () => AbonementSummaryActiveDto })
  active: AbonementSummaryActiveDto;

  @ApiProperty({ type: () => AbonementSummaryFrozenDto })
  frozen: AbonementSummaryFrozenDto;

  @ApiProperty({ type: () => AbonementSummaryExpiringDto })
  expiringThisMonth: AbonementSummaryExpiringDto;

  static fromView(this: void, view: AbonementSummaryView): AbonementSummaryDto {
    return {
      currency: view.currency,
      outstanding: {
        visits: view.outstanding.visits,
        value: MoneyUtils.format(view.outstanding.value),
      },
      active: { ...view.active },
      frozen: { ...view.frozen },
      expiringThisMonth: { ...view.expiringThisMonth },
    };
  }
}
