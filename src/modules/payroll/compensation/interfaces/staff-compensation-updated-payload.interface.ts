export interface StaffCompensationUpdatedPayload {
  effectiveFrom: string;
  serviceCommissionPercent: string | null;
  productCommissionPercent: string | null;
  loyaltySaleCommissionPercent?: string | null;
  fixedSalaryAmount: string | null;
  hourlyRate: string | null;
  salaryMode: string;
  commissionBase?: string;
  /** «Не платить процент с части, оплаченной бонусами». */
  excludeBonusPaidPart?: boolean;
  currency: string;
}
