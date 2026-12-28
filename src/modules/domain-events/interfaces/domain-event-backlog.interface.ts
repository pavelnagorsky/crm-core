/** Events of a brand its subscribers have not handled. */
export interface DomainEventBacklog {
  /** On the way: they will be handled. */
  pending: number;
  /** Given up after every retry. */
  failed: number;
}
