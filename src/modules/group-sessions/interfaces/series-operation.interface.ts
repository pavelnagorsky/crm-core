/** One action on «this and the following» as its event carries it. */
export interface SeriesOperation {
  /** The key of its one message to each client. */
  operationId: string;
  fromStartAt: string;
  clientIds: string[];
}
