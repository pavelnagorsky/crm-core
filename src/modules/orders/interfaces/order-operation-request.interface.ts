import { OrderOperationType } from '@prisma/client';

/** A keyed order operation as the client sent it. */
export interface OrderOperationRequest {
  locationId: string;
  idempotencyKey: string;
  type: OrderOperationType;
  /** Hash of the request body: the same key with another hash is a different request (409). */
  requestHash: string;
}
