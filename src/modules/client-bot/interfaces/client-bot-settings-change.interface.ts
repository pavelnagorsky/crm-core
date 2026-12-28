export interface ClientBotSettingsChange {
  greeting: string | null;
  about: string | null;
  logoFileId: string | null;
  aiEnabled: boolean;
  guestCapOff: boolean;
  /** Locations that take bookings in the bot. */
  locationIds: string[];
}
