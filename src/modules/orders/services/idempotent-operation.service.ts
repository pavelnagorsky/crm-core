import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { requireTransaction } from '../../../shared/database/transactions/transaction-context.js';
import { AdvisoryLock } from '../../../shared/database/transactions/advisory-lock.js';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { OrderOperationOutcome } from '../interfaces/order-operation-outcome.interface.js';
import { OrderOperationRef } from '../interfaces/order-operation-ref.interface.js';
import { OrderOperationReplay } from '../interfaces/order-operation-replay.interface.js';
import { OrderOperationRequest } from '../interfaces/order-operation-request.interface.js';

/** The stored ids, read field by field: the column is plain JSON. */
function refOf(value: Prisma.JsonValue): OrderOperationRef {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const { paymentOperationId, orderReturnId } = value;
  return {
    ...(typeof paymentOperationId === 'string' || paymentOperationId === null
      ? { paymentOperationId }
      : {}),
    ...(typeof orderReturnId === 'string' ? { orderReturnId } : {}),
  };
}

/**
 * The single idempotency of the order endpoints (docs/refactoring-plan.md, D8). Under the
 * advisory lock of the key it looks the key up in `OrderOperation`: a stored operation of the
 * same request is replayed from its stored ids, another request with the key is 409; a new key
 * runs the operation and stores it in the same transaction. Errors of the operation are never
 * read: whatever it throws reaches the caller as is.
 */
@Injectable()
export class IdempotentOperation {
  constructor(private readonly db: DatabaseService) {}

  async run<T>(
    request: OrderOperationRequest,
    operation: () => Promise<OrderOperationOutcome<T>>,
    replay: OrderOperationReplay<T>,
  ): Promise<T> {
    requireTransaction();
    const { locationId, idempotencyKey } = request;
    // The first lock of the operation: a key has no row to lock before it is stored.
    await AdvisoryLock.xact('order-operation', locationId, idempotencyKey);
    const stored = await this.db.orderOperation.findUnique({
      where: { locationId_idempotencyKey: { locationId, idempotencyKey } },
    });
    if (stored) {
      if (
        stored.operationType !== request.type ||
        stored.requestHash !== request.requestHash
      )
        throw new AppException(
          ErrorCode.ORDER_IDEMPOTENCY_CONFLICT,
          HttpStatus.CONFLICT,
          { orderId: stored.orderId },
        );
      return replay(stored.orderId, refOf(stored.resultRef));
    }
    const outcome = await operation();
    await this.db.orderOperation.create({
      data: {
        locationId,
        orderId: outcome.orderId,
        idempotencyKey,
        operationType: request.type,
        requestHash: request.requestHash,
        resultRef: { ...outcome.ref },
      },
    });
    return outcome.value;
  }
}
