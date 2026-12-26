/** Bookings a person has made through the bots of a brand. */
export interface BotVisitCounts {
  /** Made in the last 24 hours, cancelled ones too. */
  lastDay: number;
  upcoming: number;
  upcomingSessions: number;
}
