/** What the event is about: a booking, a document, a brand. */
export interface DomainEventSubject {
  type: string;
  id: string;
}
