/** A closed (approved or paid) payroll period: a change of a day inside it is corrected later. */
export interface LockedPayrollRange {
  startDate: Date;
  endDate: Date;
}
