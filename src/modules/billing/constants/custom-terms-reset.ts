import { Prisma } from '@prisma/client';

/** Own limits and prices are agreed for one plan and end with it. The own limits of the AI stay. */
export const CUSTOM_TERMS_RESET = {
  customStaffLimit: null,
  customLocationLimit: null,
  customCurrency: null,
  customMonthlyPrice: null,
  customYearlyPrice: null,
} satisfies Prisma.SubscriptionUncheckedUpdateInput;
