/** What the words of the model are checked against. */
export interface ReplyFacts {
  /** Data and tool answers the model has read. */
  data: string;
  /** Words of the client: a time out of them may be asked back, a price may not. */
  client: string;
  /** The texts to answer now. */
  fresh: string;
  /** Addresses that may be sent. */
  links: readonly string[];
}
