import { HttpStatus, Injectable } from '@nestjs/common';
import { OrderOperationType, Prisma } from '@prisma/client';
import { AdvisoryLock } from '../../../shared/database/advisory-lock.js';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { OrderOperationOutcome } from '../interfaces/order-operation-outcome.interface.js';
import { OrderOperationRef } from '../interfaces/order-operation-ref.interface.js';
import { OrderOperationReplay } from '../interfaces/order-operation-replay.interface.js';
import { OrderOperationRequest } from '../interfaces/order-operation-request.interface.js';

const PAYMENT_TYPES: ReadonlySet<OrderOperationType> = new Set([
  OrderOperationType.PAYMENT,
  OrderOperationType.REFUND,
]);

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
  async run<T>(
    tx: Prisma.TransactionClient,
    request: OrderOperationRequest,
    operation: () => Promise<OrderOperationOutcome<T>>,
    replay: OrderOperationReplay<T>,
  ): Promise<T> {
    const { locationId, idempotencyKey } = request;
    // The first lock of the operation: a key has no row to lock before it is stored.
    await AdvisoryLock.xact(tx, 'order-operation', locationId, idempotencyKey);
    const stored = await tx.orderOperation.findUnique({
      where: { locationId_idempotencyKey: { locationId, idempotencyKey } },
    });
    if (stored) {
      const ref = refOf(stored.resultRef);
      if (
        stored.operationType !== request.type ||
        stored.requestHash !== request.requestHash
      )
        throw this.conflict(request.type, stored.orderId, ref);
      return replay(tx, stored.orderId, ref);
    }
    const outcome = await operation();
    await tx.orderOperation.create({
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

  /** The conflict of the endpoint that was called, with the response values it documents. */
  private conflict(
    type: OrderOperationType,
    orderId: string,
    ref: OrderOperationRef,
  ): AppException {
    return PAYMENT_TYPES.has(type)
      ? new AppException(
          ErrorCode.PAYMENT_IDEMPOTENCY_CONFLICT,
          HttpStatus.CONFLICT,
          { operationId: ref.paymentOperationId ?? null },
        )
      : new AppException(
          ErrorCode.ORDER_IDEMPOTENCY_CONFLICT,
          HttpStatus.CONFLICT,
          { orderId },
        );
  }
}
