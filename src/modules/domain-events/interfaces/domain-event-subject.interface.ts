/** What the event is about: a booking, a document, a brand. */
export interface DomainEventSubject {
  type: string;
  id: string;
  /**
   * Version of the subject right after the operation that published the event. Versions of one
   * subject only grow, so a subscriber can compare two events or an event with its own mark.
   */
  version?: number;
}
