import { HeldSession } from './held-session.interface.js';

/** A scheduled session as the calendar, the load and the warnings show it. */
export interface ScheduledSession extends HeldSession {
  staffName: string;
  seats: number;
  seriesId: string | null;
  version: number;
}
