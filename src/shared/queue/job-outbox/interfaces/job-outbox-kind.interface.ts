/**
 * One outbox: rows written with their job, or without one while the queue was down. The
 * job-outbox service hands over the rows that still have no job and purges old ones.
 */
export interface JobOutboxKind<Row extends { id: string } = { id: string }> {
  /** Names the kind in logs. */
  readonly name: string;
  /** A row this old without a job is an orphan. */
  readonly orphanAfterMs: number;
  readonly batchSize: number;
  /** False when the kind delivers without the queue: it is not skipped while the queue is down. */
  readonly needsQueue: boolean;
  findOrphans(before: Date, take: number): Promise<Row[]>;
  /** Gives the row its job or delivers it; false when someone else already did. */
  handOver(row: Row): Promise<boolean>;
  /** Removes rows past their retention; returns how many. */
  purge(): Promise<number>;
}
