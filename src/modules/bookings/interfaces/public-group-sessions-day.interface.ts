import { PublicGroupSession } from './public-group-session.interface.js';

export interface PublicGroupSessionsDay {
  /** YYYY-MM-DD in the location timezone. */
  date: string;
  sessions: PublicGroupSession[];
}
