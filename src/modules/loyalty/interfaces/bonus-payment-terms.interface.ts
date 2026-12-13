import { BonusSpendScope } from '@prisma/client';

/** What the bonus program says about paying with bonuses (docs/loyalty-stage2-api.md, section 6). */
export interface BonusPaymentTerms {
  enabled: boolean;
  /** 1-100: the share of the eligible lines bonuses may pay. */
  maxPaymentPercent: number;
  spendScope: BonusSpendScope;
}
