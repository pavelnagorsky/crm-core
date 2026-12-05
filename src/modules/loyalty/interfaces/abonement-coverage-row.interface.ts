import { ValidityUnit } from '@prisma/client';

/** One abonement as the coverage query returns it. */
export interface AbonementCoverageRow {
  accountId: string;
  name: string;
  issuedAt: Date;
  validUntil: string | null;
  startDeadline: string | null;
  validityValue: number;
  validityUnit: ValidityUnit;
  freezes: { startDate: string; endDate: string }[];
  levelIds: string[];
  counters: {
    id: string;
    title: string;
    initialVisits: number;
    balance: number;
    reserved: number;
    visitPrice: string;
    serviceIds: string[];
  }[];
}
