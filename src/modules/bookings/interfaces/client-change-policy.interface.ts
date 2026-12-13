/** Location settings that decide whether and until when a guest moves and cancels a booking. */
export interface ClientChangePolicy {
  clientChangesEnabled: boolean;
  clientChangeNoticeMinutes: number;
}
