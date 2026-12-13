/** One occasion of a scenario: a client to write to and what the message names. */
export interface MailingOccasion {
  clientId: string;
  occasionKey: string;
  service: string;
  staff: string;
  /** What the link opens: «Пора повторить» opens the service with its staff. */
  serviceId: string | null;
  staffId: string | null;
}
