import { RenewalProblem } from '@prisma/client';

/** The paid time an auto-renewal goes on from. */
export interface RenewalTerm {
  periodEnd: Date;
  /** Nothing is charged from here on. */
  graceEndsAt: Date;
  /** Closed or switched off: nothing is charged at all. */
  problem: RenewalProblem | null;
}
