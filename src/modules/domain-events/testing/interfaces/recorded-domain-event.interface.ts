import { Prisma } from '@prisma/client';
import { DomainEventInput } from '../../interfaces/domain-event-input.interface.js';

/** One `publish` call seen by `RecordingPublisher`. */
export interface RecordedDomainEvent<TData = unknown> {
  id: string;
  tx: Prisma.TransactionClient;
  type: string;
  version: number;
  input: DomainEventInput<TData>;
}
