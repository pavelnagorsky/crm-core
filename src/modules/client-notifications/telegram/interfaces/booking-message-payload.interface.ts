/** What a message about a visit remembers; the rest is read when its words are made. */
export interface BookingMessagePayload {
  /** The visit it is about: moved since then, the message is out of date. ISO. */
  startAt: string;
  /** Where staff moved it from. ISO. */
  previousStartAt?: string;
}
