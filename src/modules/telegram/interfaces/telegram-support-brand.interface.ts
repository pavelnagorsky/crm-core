import { BusinessRole } from '@prisma/client';
import { BrandPlanSummary } from '../../billing/interfaces/brand-plan-summary.interface.js';

/** A business of a person who writes to support. */
export interface TelegramSupportBrand extends BrandPlanSummary {
  name: string;
  /** The highest one the person has in this business. */
  role: BusinessRole;
  adminUrl: string;
}
