import { AiAddonPeriod } from '@prisma/client';

/** What a payment for the AI would do, computed without writing. */
export interface AiPaymentProjection {
  /** New months, or for UPGRADE the paid ones that get the bigger pack. In the order of time, never empty. */
  months: Pick<AiAddonPeriod, 'startsAt' | 'endsAt'>[];
}
