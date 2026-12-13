import type { LoyaltyBonusProgram } from '@prisma/client';
import type { FieldDescriptor } from '../../audit/interfaces/field-descriptor.interface.js';

/** How the journal shows the program fields of BONUS_PROGRAM_UPDATED; `enabled` is shared with price rules. */
export const BONUS_PROGRAM_AUDIT_FIELDS: FieldDescriptor<LoyaltyBonusProgram>[] = [
  { key: 'countPurchasesFrom', type: 'date' },
  { key: 'bonusSpendScope', i18n: 'bonusSpendScope' },
  { key: 'earnOnPrepaidSales', i18n: 'booleanValue' },
];
