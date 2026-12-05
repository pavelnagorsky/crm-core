import { OrderOperationType } from '@prisma/client';
import { PrismaErrorCode } from '../../../shared/database/prisma-error-codes.js';
import { IdempotentOperation } from './idempotent-operation.service.js';

const request = {
  locationId: 'loc-1',
  idempotencyKey: 'key-1',
  type: OrderOperationType.RETURN,
  requestHash: 'a'.repeat(64),
};

function setup(stored: Record<string, unknown> | null = null) {
  const tx = {
    $executeRaw: vi.fn().mockResolvedValue(1),
    orderOperation: {
      findUnique: vi.fn().mockResolvedValue(stored),
      create: vi.fn(),
    },
  };
  const operation = vi.fn().mockResolvedValue({
    value: 'first',
    orderId: 'order-1',
    ref: { orderReturnId: 'return-1', paymentOperationId: 'pay-1' },
  });
  const replay = vi.fn().mockResolvedValue('replayed');
  return { tx, operation, replay, idempotency: new IdempotentOperation() };
}

describe('IdempotentOperation', () => {
  it('locks the key, finds nothing, runs the operation and stores it', async () => {
    const { tx, operation, replay, idempotency } = setup();

    await expect(
      idempotency.run(tx as never, request, operation, replay),
    ).resolves.toBe('first');

    const [strings, key] = tx.$executeRaw.mock.calls[0] as [string[], string];
    expect(strings.join('?')).toContain(
      'pg_advisory_xact_lock(hashtextextended(?, 0))',
    );
    expect(key).toBe('["order-operation","loc-1","key-1"]');
    expect(tx.$executeRaw.mock.invocationCallOrder[0]).toBeLessThan(
      tx.orderOperation.findUnique.mock.invocationCallOrder[0],
    );
    expect(tx.orderOperation.findUnique).toHaveBeenCalledWith({
      where: {
        locationId_idempotencyKey: {
          locationId: 'loc-1',
          idempotencyKey: 'key-1',
        },
      },
    });
    expect(tx.orderOperation.create).toHaveBeenCalledWith({
      data: {
        locationId: 'loc-1',
        orderId: 'order-1',
        idempotencyKey: 'key-1',
        operationType: OrderOperationType.RETURN,
        requestHash: request.requestHash,
        resultRef: { orderReturnId: 'return-1', paymentOperationId: 'pay-1' },
      },
    });
    expect(replay).not.toHaveBeenCalled();
  });

  it('replays a stored operation of the same request from its ids', async () => {
    const { tx, operation, replay, idempotency } = setup({
      orderId: 'order-1',
      operationType: OrderOperationType.RETURN,
      requestHash: request.requestHash,
      resultRef: {
        orderReturnId: 'return-1',
        paymentOperationId: 'pay-1',
        junk: 1,
      },
    });

    await expect(
      idempotency.run(tx as never, request, operation, replay),
    ).resolves.toBe('replayed');

    expect(replay).toHaveBeenCalledWith(tx, 'order-1', {
      orderReturnId: 'return-1',
      paymentOperationId: 'pay-1',
    });
    expect(operation).not.toHaveBeenCalled();
    expect(tx.orderOperation.create).not.toHaveBeenCalled();
  });

  it('reads a stored operation without ids as an empty reference', async () => {
    const { tx, operation, replay, idempotency } = setup({
      orderId: 'order-1',
      operationType: OrderOperationType.RETURN,
      requestHash: request.requestHash,
      resultRef: [],
    });
    await idempotency.run(tx as never, request, operation, replay);
    expect(replay).toHaveBeenCalledWith(tx, 'order-1', {});
  });

  it.each([
    { operationType: OrderOperationType.RETURN, requestHash: 'b'.repeat(64) },
    {
      operationType: OrderOperationType.SALE,
      requestHash: request.requestHash,
    },
  ])(
    '409 ORDER_IDEMPOTENCY_CONFLICT for another request with the key: %j',
    async (stored) => {
      const { tx, operation, replay, idempotency } = setup({
        ...stored,
        orderId: 'order-9',
        resultRef: {},
      });
      await expect(
        idempotency.run(tx as never, request, operation, replay),
      ).rejects.toMatchObject({
        errorCode: 'ORDER_IDEMPOTENCY_CONFLICT',
        status: 409,
        payload: { orderId: 'order-9' },
      });
      expect(operation).not.toHaveBeenCalled();
    },
  );

  it.each([OrderOperationType.PAYMENT, OrderOperationType.REFUND])(
    '409 PAYMENT_IDEMPOTENCY_CONFLICT with the stored payment for %s',
    async (type) => {
      const { tx, operation, replay, idempotency } = setup({
        orderId: 'order-1',
        operationType: OrderOperationType.CONFIRM_PRODUCT_ITEMS,
        requestHash: request.requestHash,
        resultRef: { paymentOperationId: 'pay-7' },
      });
      await expect(
        idempotency.run(tx as never, { ...request, type }, operation, replay),
      ).rejects.toMatchObject({
        errorCode: 'PAYMENT_IDEMPOTENCY_CONFLICT',
        status: 409,
        payload: { operationId: 'pay-7' },
      });
    },
  );

  it('lets any error of the operation through untouched and stores nothing', async () => {
    const { tx, operation, replay, idempotency } = setup();
    const conflict = Object.assign(new Error('Unique constraint failed'), {
      code: PrismaErrorCode.UNIQUE_CONSTRAINT_VIOLATION,
      meta: { target: ['locationId', 'idempotencyKey'] },
    });
    operation.mockRejectedValue(conflict);

    await expect(
      idempotency.run(tx as never, request, operation, replay),
    ).rejects.toBe(conflict);
    expect(tx.orderOperation.create).not.toHaveBeenCalled();
    expect(replay).not.toHaveBeenCalled();
  });
});
