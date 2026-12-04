/** A PENDING booking whose start has passed, as the 22:00 cron reads it. */
export interface UnansweredRequestCandidate {
  id: string;
  locationId: string;
  startAt: Date;
  clientFirstName: string;
  clientLastName: string;
  items: { staff: { userId: string | null } }[];
  location: { timezone: string };
}
