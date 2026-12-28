import { AnalyticsChange } from './analytics-change.interface.js';
import { AnalyticsJourney } from './analytics-journey.interface.js';
import { AnalyticsRegistrations } from './analytics-registrations.interface.js';
import { AnalyticsSlice } from './analytics-slice.interface.js';
import { AnalyticsSnapshot } from './analytics-snapshot.interface.js';
import { AnalyticsWeek } from './analytics-week.interface.js';

export interface GrowthSnapshot extends AnalyticsSnapshot {
  people: AnalyticsRegistrations;
  registrations: AnalyticsChange;
  invited: number;
  newBusinesses: AnalyticsChange;
  working: AnalyticsChange;
  businesses: number;
  notRenewed: number;
  journey: Omit<AnalyticsJourney, 'notSetUp' | 'notWorked' | 'notPaid'>;
  weeks: Pick<AnalyticsWeek, 'weekStart'>[];
  sources: AnalyticsSlice[] | null;
  methods: AnalyticsSlice[] | null;
}
