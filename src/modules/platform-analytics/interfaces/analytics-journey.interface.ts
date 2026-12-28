import { AnalyticsJourneyStep } from '../enums/analytics-journey-step.enum.js';

/** How far the people got. One business stands for a person: the one that got the furthest. */
export interface AnalyticsJourney {
  reached: Record<AnalyticsJourneyStep, number>;
  /** Registered lately and did not pay: the trial goes on. */
  onTheWay: number;
  withoutBusiness: number;
  notSetUp: string[];
  notWorked: string[];
  notPaid: string[];
  /** Of `notPaid`. */
  notPaidOnTrial: number;
}
