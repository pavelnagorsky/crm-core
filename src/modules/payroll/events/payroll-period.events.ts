import { defineDomainEvent } from '../../domain-events/define-domain-event.js';

/** Facts of a payroll period. Subject: `PAYROLL`, the period. */

export const PayrollPeriodCreated = defineDomainEvent<{ periodId: string }>(
  'payroll-period.created',
);

export const PayrollPeriodDeleted = defineDomainEvent<{ periodId: string }>(
  'payroll-period.deleted',
);

/** Results of the period (re)calculated. */
export const PayrollPeriodCalculated = defineDomainEvent<{
  periodId: string;
  staffCount: number;
}>('payroll-period.calculated');

export const PayrollPeriodApproved = defineDomainEvent<{ periodId: string }>(
  'payroll-period.approved',
);

export const PayrollPeriodPaid = defineDomainEvent<{ periodId: string }>(
  'payroll-period.paid',
);

/** A correction added to a result of an approved or paid period. */
export const PayrollResultCorrected = defineDomainEvent<{
  resultId: string;
  earningId: string;
  staffId: string;
}>('payroll-result.corrected');
