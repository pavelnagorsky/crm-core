export interface SalonSmsSnapshot {
  sent: number;
  /** Refused or not delivered. */
  failed: number;
  /** Locations whose service refused a message. */
  failingSalons: number;
  /** Of any time. */
  lastSentAt: Date | null;
}
