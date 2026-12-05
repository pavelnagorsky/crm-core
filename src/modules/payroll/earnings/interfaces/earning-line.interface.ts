import { Prisma, StaffEarningType } from '@prisma/client';

export interface EarningLine {
  id?: string;
  type: StaffEarningType;
  amount: Prisma.Decimal | string | number;
  earnedOn?: Date;
}
