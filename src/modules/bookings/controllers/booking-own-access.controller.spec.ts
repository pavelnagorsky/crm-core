import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Claim } from '../../access/enums/claim.enum.js';
import { Read, addGrant, removeGrant } from '../../access/utils/permission.js';
import { PermissionGuard } from '../../auth/guards/permission.guard.js';
import { tokenPayload } from '../../auth/testing/factories/token-payload.factory.js';
import { StaffAccessService } from '../../staff/services/staff-access.service.js';
import { Prisma } from '@prisma/client';
import { PaymentInputMethod } from '../../payments/enums/payment-input-method.enum.js';
import { BookingStatus } from '../enums/booking-status.enum.js';
import { BookingAccessService } from '../services/booking-access.service.js';
import { booking } from '../testing/factories/booking.factory.js';
import { BookingsController } from './bookings.controller.js';
import { BookingPaymentController } from './booking-payment.controller.js';

describe('Staff booking API', () => {
  const current = booking({ locationId: 'location-1' });
  const bookings = {
    findByIdInLocation: vi.fn(),
    findTrafficDetails: vi
      .fn()
      .mockResolvedValue({ touch: null, isClientAcquisition: false }),
    statusSteps: vi.fn().mockResolvedValue([]),
    updateStatus: vi.fn(),
    update: vi.fn(),
    cancel: vi.fn(),
    search: vi.fn(),
    getStatusCounts: vi.fn(),
    summary: vi.fn(),
    pay: vi.fn(),
    versionOf: vi.fn().mockResolvedValue(1),
  };
  const staff = {
    resolveOwnProfile: vi.fn().mockResolvedValue({ id: 'anna' }),
  };
  const access = new BookingAccessService(
    new StaffAccessService(staff as never),
  );
  const reviews = { findForBooking: vi.fn() };
  const controller = new BookingsController(
    bookings as never,
    {} as never,
    {} as never,
    {} as never,
    access,
    {} as never,
    reviews as never,
    { find: vi.fn().mockResolvedValue(null) } as never,
    {
      pendingNotice: vi.fn().mockResolvedValue(null),
      pendingNotices: vi.fn().mockResolvedValue(new Map()),
      knownBooking: vi.fn().mockResolvedValue(null),
      expectedNotice: vi.fn().mockResolvedValue(null),
      smsSummary: vi.fn().mockResolvedValue(new Map()),
    } as never,
    // Read, history, payment reads and lifecycle: one mock of the methods the tests call.
    bookings as never,
    bookings as never,
    bookings as never,
    bookings as never,
    {} as never,
    {} as never,
  );
  const payments = new BookingPaymentController(
    bookings as never,
    access,
    {} as never,
    {} as never,
  );
  const review = {
    id: 'review-1',
    locationId: 'location-1',
    bookingId: current.id,
    clientId: null,
    authorFirstName: 'Анна',
    authorLastName: 'Козлова',
    rating: 2,
    text: 'Долго ждали',
    reviewedAt: new Date('2026-10-01T10:00:00Z'),
    status: 'HIDDEN',
    hiddenAt: new Date('2026-10-02T10:00:00Z'),
    hiddenReason: 'спам',
    replyText: null,
    repliedAt: null,
    repliedByName: null,
    source: null,
    importKey: null,
    importBatchId: null,
    createdAt: new Date('2026-10-01T10:00:00Z'),
    updatedAt: new Date('2026-10-02T10:00:00Z'),
    staff: [{ reviewId: 'review-1', staffId: 'anna', staffName: 'Анна' }],
  };
  const guard = new PermissionGuard(new Reflector());

  beforeEach(() => {
    vi.clearAllMocks();
    bookings.findByIdInLocation.mockResolvedValue(current);
    reviews.findForBooking.mockResolvedValue(review);
    bookings.updateStatus.mockResolvedValue(current);
    bookings.cancel.mockResolvedValue(current);
    bookings.search.mockResolvedValue({ items: [], totalItems: 0 });
    bookings.getStatusCounts.mockResolvedValue([]);
    bookings.summary.mockResolvedValue({
      bookingId: current.id,
      orderId: null,
      servicesAmount: new Prisma.Decimal(0),
      productsAmount: new Prisma.Decimal(0),
      amountDue: new Prisma.Decimal(0),
      totals: null,
    });
    bookings.pay.mockResolvedValue({ orderId: 'order-1', operationId: 'op-1' });
    bookings.update.mockResolvedValue(current);
  });

  const handlerContext = (handler: unknown, controllerClass: unknown) =>
    ({
      getHandler: () => handler,
      getClass: () => controllerClass,
      switchToHttp: () => ({
        getRequest: () => ({
          user: tokenPayload('STAFF'),
          params: { locationId: 'location-1' },
        }),
      }),
    }) as unknown as ExecutionContext;
  const staffContext = (operation: keyof BookingsController) =>
    handlerContext(BookingsController.prototype[operation], BookingsController);
  const paymentContext = (operation: keyof BookingPaymentController) =>
    handlerContext(
      BookingPaymentController.prototype[operation],
      BookingPaymentController,
    );

  it.each(['export', 'delete', 'generateClientToken'] as const)(
    'denies the administrative endpoint %s',
    (operation) => {
      expect(() => guard.canActivate(staffContext(operation))).toThrow(
        ForbiddenException,
      );
    },
  );

  it('denies adding products to a visit order', () => {
    expect(() => guard.canActivate(paymentContext('addItems'))).toThrow(
      ForbiddenException,
    );
  });

  it.each([
    'createManual',
    'getClientBookingSummary',
    'getPopularServices',
  ] as const)(
    'opens the booking dialog endpoint %s to own-booking staff',
    (operation) => {
      expect(guard.canActivate(staffContext(operation))).toBe(true);
    },
  );

  it.each([
    BookingStatus.CONFIRMED,
    BookingStatus.NO_SHOW,
    BookingStatus.COMPLETED,
  ] as const)(
    'allows the participant to set %s without order management',
    async (status) => {
      await controller.updateStatus(
        'location-1',
        current.id,
        { status, expectedVersion: 0 },
        tokenPayload('STAFF'),
      );
      expect(bookings.updateStatus).toHaveBeenCalledWith(
        current,
        expect.objectContaining({ id: 'user-1' }),
        { status, expectedVersion: 0 },
      );
    },
  );

  it.each([true, false])(
    'returns isCustomTime=%s in booking details and search',
    async (isCustomTime) => {
      const visit = booking({ locationId: 'location-1', isCustomTime });
      bookings.findByIdInLocation.mockResolvedValueOnce(visit);
      bookings.search.mockResolvedValueOnce({ items: [visit], totalItems: 1 });

      const details = await controller.findById(
        'location-1',
        visit.id,
        tokenPayload('STAFF'),
      );
      const search = await controller.search(
        'location-1',
        { page: 1, pageSize: 10 },
        tokenPayload('STAFF'),
      );

      expect(details.responseValue).toMatchObject({
        channel: 'MANUAL',
        isCustomTime,
      });
      expect(search.responseValue?.items[0]).toMatchObject({
        channel: 'MANUAL',
        isCustomTime,
      });
    },
  );

  it('shows the review of the visit, hidden ones included, to review readers', async () => {
    const details = await controller.findById(
      'location-1',
      current.id,
      tokenPayload('MANAGER'),
    );
    expect(reviews.findForBooking).toHaveBeenCalledWith(current.id);
    expect(details.responseValue?.review).toMatchObject({
      id: 'review-1',
      rating: 2,
      status: 'HIDDEN',
      hiddenReason: 'спам',
      staff: [{ id: 'anna', name: 'Анна' }],
    });
  });

  it('keeps the review away from participants without review:read', async () => {
    const details = await controller.findById(
      'location-1',
      current.id,
      tokenPayload('STAFF'),
    );
    expect(details.responseValue?.review).toBeNull();

    const manager = tokenPayload('MANAGER');
    removeGrant(manager.permissions!['L:location-1'], Read(Claim.REVIEW));
    const withoutGrant = await controller.findById(
      'location-1',
      current.id,
      manager,
    );
    expect(withoutGrant.responseValue?.review).toBeNull();
    expect(reviews.findForBooking).not.toHaveBeenCalled();
  });

  it('returns null when the visit has no review', async () => {
    reviews.findForBooking.mockResolvedValue(null);
    const details = await controller.findById(
      'location-1',
      current.id,
      tokenPayload('MANAGER'),
    );
    expect(details.responseValue?.review).toBeNull();
  });

  it('allows cancellation before completion', async () => {
    await controller.cancel(
      'location-1',
      current.id,
      { expectedVersion: 0 },
      tokenPayload('STAFF'),
    );
    expect(bookings.cancel).toHaveBeenCalledOnce();
  });

  it('rejects all mutations of another booking before invoking the write service', async () => {
    bookings.findByIdInLocation.mockResolvedValue(
      booking({ locationId: 'location-1', item: { staffId: 'boris' } }),
    );
    const token = tokenPayload('STAFF');
    addGrant(token.permissions!['L:location-1'], Read(Claim.BOOKING));
    await expect(
      controller.updateStatus(
        'location-1',
        current.id,
        { status: BookingStatus.COMPLETED, expectedVersion: 0 },
        token,
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      controller.cancel('location-1', current.id, { expectedVersion: 0 }, token),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      controller.update('location-1', current.id, { notes: 'changed', expectedVersion: 0 }, token),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(bookings.updateStatus).not.toHaveBeenCalled();
    expect(bookings.cancel).not.toHaveBeenCalled();
    expect(bookings.update).not.toHaveBeenCalled();
  });

  it('denies cancellation and status reversal after completion', async () => {
    bookings.findByIdInLocation.mockResolvedValue({
      ...current,
      status: BookingStatus.COMPLETED,
    });
    await expect(
      controller.cancel('location-1', current.id, { expectedVersion: 0 }, tokenPayload('STAFF')),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      controller.updateStatus(
        'location-1',
        current.id,
        { status: BookingStatus.NO_SHOW, expectedVersion: 0 },
        tokenPayload('STAFF'),
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(bookings.cancel).not.toHaveBeenCalled();
    expect(bookings.updateStatus).not.toHaveBeenCalled();
  });

  it('opens paying a visit to own-booking staff', () => {
    expect(guard.canActivate(paymentContext('pay'))).toBe(true);
  });

  const payDto = {
    method: PaymentInputMethod.CASH,
    idempotencyKey: 'key-1',
    expectedVersion: 0,
  };

  it('lets a master record the payment of their visit without replacing one', async () => {
    const result = await payments.pay(
      'location-1',
      current.id,
      payDto,
      tokenPayload('STAFF'),
    );
    expect(bookings.pay).toHaveBeenCalledWith(
      current,
      payDto,
      expect.objectContaining({ id: 'user-1' }),
      false,
      'anna',
      false,
    );
    expect(result.responseValue).toEqual({
      id: current.id,
      orderId: 'order-1',
      operationId: 'op-1',
      version: 1,
    });
  });

  it('lets an owner replace a payment', async () => {
    await payments.pay('location-1', current.id, payDto, tokenPayload());
    expect(bookings.pay).toHaveBeenCalledWith(
      current,
      payDto,
      expect.anything(),
      true,
      undefined,
      true,
    );
  });

  it('keeps product sales and visits of others away from a master', async () => {
    await expect(
      payments.pay(
        'location-1',
        current.id,
        { ...payDto, confirmProductItemIds: ['item-1'] },
        tokenPayload('STAFF'),
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
    bookings.findByIdInLocation.mockResolvedValue(
      booking({ locationId: 'location-1', item: { staffId: 'boris' } }),
    );
    await expect(
      payments.pay('location-1', current.id, payDto, tokenPayload('STAFF')),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(bookings.pay).not.toHaveBeenCalled();
  });

  it('needs order:write to sell products in a booking edit', async () => {
    await expect(
      controller.update(
        'location-1',
        current.id,
        { confirmProductItemIds: ['item-1'], expectedVersion: 0 },
        tokenPayload('STAFF'),
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(bookings.update).not.toHaveBeenCalled();
    await controller.update(
      'location-1',
      current.id,
      { payment: payDto, expectedVersion: 0 },
      tokenPayload('STAFF'),
    );
    expect(bookings.update).toHaveBeenCalledWith(
      current,
      expect.anything(),
      { payment: payDto, expectedVersion: 0 },
      false,
      false,
    );
  });

  it('passes mandatory participation to lists and counters', async () => {
    const dto = { page: 1, pageSize: 10, staffIds: ['boris'] };
    await controller.search('location-1', dto, tokenPayload('STAFF'));
    await controller.getStatusCounts('location-1', tokenPayload('STAFF'));
    expect(bookings.search).toHaveBeenCalledWith('location-1', dto, 'anna');
    expect(bookings.getStatusCounts).toHaveBeenCalledWith('location-1', 'anna');
  });
});
