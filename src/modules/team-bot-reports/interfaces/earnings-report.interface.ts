import { StaffLastPaidPayroll } from '../../payroll/periods/interfaces/staff-last-paid-payroll.interface.js';
import { AccruedPay } from './accrued-pay.interface.js';

/** The pay of the person in one location. */
export interface EarningsReport {
  locationId: string;
  name: string;
  currency: string;
  today: AccruedPay;
  week: AccruedPay;
  month: AccruedPay;
  lastPaid: StaffLastPaidPayroll | null;
}
