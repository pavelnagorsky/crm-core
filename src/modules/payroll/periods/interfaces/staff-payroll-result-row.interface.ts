import { PayrollPeriod, PayrollResult } from '@prisma/client';

export type StaffPayrollResultRow = PayrollResult & { period: PayrollPeriod };
