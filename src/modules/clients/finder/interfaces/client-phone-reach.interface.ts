/** Whose full phone numbers a person sees in a business (crm-frontend docs/team-bot-stage-1-tech-plan.md, section 5). */
export interface ClientPhoneReach {
  /** `client:read` of the business: every client. */
  all: boolean;
  /** Locations where the person runs all bookings: every client booked there. */
  locationIds: string[];
  /** The person's own staff profiles: clients booked with them, cancelled bookings aside. */
  staffIds: string[];
}
