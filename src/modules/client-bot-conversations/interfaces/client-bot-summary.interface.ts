/** What the bot of a business has done since a moment. */
export interface ClientBotSummary {
  since: Date;
  people: number;
  bookings: number;
  staffTalks: number;
}
