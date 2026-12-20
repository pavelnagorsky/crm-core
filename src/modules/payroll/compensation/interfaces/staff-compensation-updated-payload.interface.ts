export interface StaffCompensationUpdatedPayload {
  effectiveFrom: string;
  serviceCommissionPercent: string | null;
  productCommissionPercent: string | null;
  loyaltySaleCommissionPercent?: string | null;
  /** Absent in entries written before group sessions had a pay. */
  groupSessionRate?: string | null;
  groupAttendeeRate?: string | null;
  fixedSalaryAmount: string | null;
  hourlyRate: string | null;
  salaryMode: string;
  commissionBase?: string;
  /** «Не платить процент с части, оплаченной бонусами». */
  excludeBonusPaidPart?: boolean;
  currency: string;
}
