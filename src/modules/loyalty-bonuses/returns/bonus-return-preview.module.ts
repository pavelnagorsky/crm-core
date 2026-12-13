import { Module } from '@nestjs/common';
import { LoyaltyModule } from '../../loyalty/loyalty.module.js';
import { BonusReturnPreviewFacade } from './bonus-return-preview.facade.js';

/**
 * The bonus line of the return window (docs/loyalty-stage2-api.md, section 3). Imports only
 * loyalty (the balance), so orders can import it: LoyaltyBonusesModule itself imports orders.
 */
@Module({
  imports: [LoyaltyModule],
  providers: [BonusReturnPreviewFacade],
  exports: [BonusReturnPreviewFacade],
})
export class BonusReturnPreviewModule {}
