import { HttpStatus } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AppException } from '../../../../shared/exceptions/app.exception.js';
import { UpdateBookingDto } from '../../dto/update-booking.dto.js';
import { BookingStatus } from '../../enums/booking-status.enum.js';
import { booking } from '../../testing/factories/booking.factory.js';
import { BookingRepricingService } from './booking-repricing.service.js';
import { BookingChangeDraftService } from './booking-change-draft.service.js';

function setup() {
  const reschedule = { planMove: vi.fn() };
  const repricing = {
    plan: vi.fn().mockResolvedValue(null),
    // The real write builder: the draft applies exactly what the edit would store.
    bookingWrite: BookingRepricingService.prototype.bookingWrite,
    addedItems: BookingRepricingService.prototype['addedItems'],
  };
  const clientLink = { resolve: vi.fn().mockResolvedValue(null) };
  const composition = { plan: vi.fn() };
  const service = new BookingChangeDraftService(
    reschedule as never,
    repricing as never,
    clientLink as never,
    composition as never,
  );
  return { service, reschedule, repricing, clientLink, composition };
}

function errorCode(error: unknown): unknown {
  return error instanceof AppException ? error.errorCode : error;
}

describe('BookingChangeDraftService', () => {
  const completed = booking({
    status: BookingStatus.COMPLETED,
    startAt: new Date('2026-11-28T10:00:00Z'),
    endAt: new Date('2026-11-28T11:00:00Z'),
    item: {
      startAt: new Date('2026-11-28T10:00:00Z'),
      endAt: new Date('2026-11-28T11:00:00Z'),
    },
  });
  const [item] = completed.items;

  it('an edit of a price gives the item the custom price, without writing', async () => {
    const { service, repricing, clientLink } = setup();
    const dto = {
      items: [{ id: item.id, customPrice: '35.00' }],
    } as UpdateBookingDto;

    const draft = await service.update(completed, dto);

    expect(draft.items[0].customPrice?.toFixed(2)).toBe('35.00');
    expect(draft.status).toBe(BookingStatus.COMPLETED);
    expect(draft.startAt).toEqual(completed.startAt);
    expect(clientLink.resolve).toHaveBeenCalledWith(completed, dto);
    expect(repricing.plan).toHaveBeenCalledWith(
      completed,
      { items: [{ id: item.id, customPrice: '35.00' }] },
      completed.items,
      completed.clientId,
      null,
    );
  });

  it('the price the item already has is not a custom price', async () => {
    const { service } = setup();
    const draft = await service.update(completed, {
      items: [{ id: item.id, customPrice: item.chargedPrice.toFixed(2) }],
    } as UpdateBookingDto);
    expect(draft.items[0].customPrice).toBeNull();
  });

  it('a move takes the planned items and the new layers of the repricing', async () => {
    const { service, reschedule, repricing } = setup();
    const moved = [
      {
        ...item,
        staffId: 'olga',
        staffName: 'Olga',
        startAt: new Date('2026-12-02T10:00:00Z'),
        endAt: new Date('2026-12-02T11:00:00Z'),
      },
    ];
    reschedule.planMove.mockResolvedValue({ items: moved });
    repricing.plan.mockResolvedValue({
      itemIds: [item.id],
      itemUpdates: [
        {
          where: { id: item.id },
          data: {
            listPrice: new Prisma.Decimal('70.00'),
            discountTotal: new Prisma.Decimal('0.00'),
            chargedPrice: new Prisma.Decimal('70.00'),
            customPrice: null,
          },
        },
      ],
      promoCode: 'AUTUMN',
      ruleIds: [],
      clientId: completed.clientId,
      visitStartAt: moved[0].startAt,
      abonementHold: null,
    });
    const dto = {
      startAt: '2026-12-02T13:00:00',
      staffId: 'olga',
    } as UpdateBookingDto;

    const draft = await service.update(completed, dto);

    expect(reschedule.planMove).toHaveBeenCalledWith(
      completed,
      dto,
      false,
      null,
    );
    expect(draft.items[0].staffId).toBe('olga');
    expect(draft.items[0].chargedPrice.toFixed(2)).toBe('70.00');
    expect(draft.startAt).toEqual(moved[0].startAt);
    expect(draft.endAt).toEqual(moved[0].endAt);
    expect(draft.promoCode).toBe('AUTUMN');
  });

  it('a new length is laid out and priced as the edit does', async () => {
    const { service, reschedule, repricing, composition } = setup();
    const planned = { items: [{ ...item, serviceDuration: 90 }] };
    composition.plan.mockResolvedValue(planned);
    const longer = [
      { ...item, serviceDuration: 90, endAt: new Date('2026-11-28T11:30:00Z') },
    ];
    reschedule.planMove.mockResolvedValue({ items: longer });
    repricing.plan.mockResolvedValue({
      itemIds: [item.id],
      itemUpdates: [
        {
          where: { id: item.id },
          data: {
            chargedPrice: new Prisma.Decimal('75.00'),
            customPrice: null,
          },
        },
      ],
      promoCode: null,
      ruleIds: [],
      clientId: completed.clientId,
      visitStartAt: item.startAt,
      abonementHold: null,
    });
    const dto = {
      items: [{ id: item.id, durationMinutes: 90 }],
      expectedTotal: '75.00',
    } as UpdateBookingDto;

    const draft = await service.update(completed, dto);

    expect(composition.plan).toHaveBeenCalledWith(
      completed,
      [],
      [],
      [{ itemId: item.id, durationMinutes: 90, people: undefined }],
    );
    expect(reschedule.planMove).toHaveBeenCalledWith(
      completed,
      dto,
      false,
      planned,
    );
    expect(draft.items[0].serviceDuration).toBe(90);
    expect(draft.items[0].chargedPrice.toFixed(2)).toBe('75.00');
    expect(draft.endAt).toEqual(longer[0].endAt);
  });

  it('a payment completes a visit that has started, as the edit does', async () => {
    const { service } = setup();
    const started = { ...completed, status: BookingStatus.CONFIRMED };
    const draft = await service.update(started, {
      payment: { method: 'CASH' },
    } as unknown as UpdateBookingDto);
    expect(draft.status).toBe(BookingStatus.COMPLETED);
  });

  it('a new client by phone is looked up, never created', async () => {
    const { service, clientLink, repricing } = setup();
    clientLink.resolve.mockResolvedValue({ clientId: null });
    const dto = {
      linkClientByPhone: true,
      firstName: 'Ira',
      phone: '+375290000009',
    } as UpdateBookingDto;

    const draft = await service.update(completed, dto);

    expect(draft.clientId).toBeNull();
    expect(repricing.plan.mock.calls[0][3]).toBeNull();
  });

  it('status, cancel and delete give the visit as the action leaves it', () => {
    const { service } = setup();
    expect(service.status(completed, BookingStatus.NO_SHOW).status).toBe(
      BookingStatus.NO_SHOW,
    );
    expect(service.status(completed, BookingStatus.COMPLETED)).toBe(completed);
    const cancelled = service.cancel(completed);
    expect(cancelled.status).toBe(BookingStatus.CANCELLED);
    expect(cancelled.cancelledAt).toBeInstanceOf(Date);
    expect(service.delete(completed).deletedAt).toBeInstanceOf(Date);
    expect(completed.deletedAt).toBeNull();
  });

  it('fails as the action fails', async () => {
    const { service } = setup();
    const future = booking({ startAt: new Date(Date.now() + 86_400_000) });
    let caught: unknown;
    try {
      service.status(future, BookingStatus.COMPLETED);
    } catch (error) {
      caught = error;
    }
    expect(errorCode(caught)).toBe('BOOKING_STATUS_BEFORE_START');
    expect(() =>
      service.cancel({ ...completed, status: BookingStatus.CANCELLED }),
    ).toThrow(AppException);
    await expect(
      service.update(completed, {
        items: [{ id: 'unknown', customPrice: '1.00' }],
      } as UpdateBookingDto),
    ).rejects.toMatchObject({ status: HttpStatus.NOT_FOUND });
    await expect(
      service.update(completed, { pricing: 'RECALCULATE' } as UpdateBookingDto),
    ).rejects.toBeInstanceOf(AppException);
  });
});
