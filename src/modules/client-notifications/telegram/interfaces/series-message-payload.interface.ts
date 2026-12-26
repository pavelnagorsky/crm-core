/** What a message about a series remembers: enough to tell it by SMS when Telegram fails. */
export interface SeriesMessagePayload {
  seriesId: string;
  clientId: string;
  /** From this session on. ISO. */
  fromStartAt: string;
  reason: string | null;
}
