import { HttpStatus } from '@nestjs/common';
import { testDb } from '../../../shared/database/transactions/testing/test-database.js';
import { BookingChannelStatus } from '../enums/booking-channel-status.enum.js';
import { BookingChannelAttributionService } from './booking-channel-attribution.service.js';
import { BookingChannel } from '../../bookings/enums/booking-channel.enum.js';
import { AppException } from '../../../shared/exceptions/app.exception.js';

const ACTIVE = { deletedAt: null, brand: { deletedAt: null } };

function service() {
  const db = {
    bookingPage: { findFirst: vi.fn() },
    bookingWidget: { findFirst: vi.fn() },
  };
  return { db, service: new BookingChannelAttributionService(testDb(db)) };
}

describe('BookingChannelAttributionService', () => {
  it('rejects both channel ids', async () => {
    const { service: attribution } = service();
    const error = await attribution.resolve('b1', 'page', 'widget').then(
      () => null,
      (caught: unknown) => caught,
    );
    expect(error).toBeInstanceOf(AppException);
    expect((error as AppException).errorCode).toBe('BOOKING_CHANNEL_CONFLICT');
    expect((error as AppException).getStatus()).toBe(HttpStatus.BAD_REQUEST);
  });

  it('keeps an unattributed public booking on the public page channel', async () => {
    const { service: attribution, db } = service();
    await expect(
      attribution.resolve('b1', undefined, undefined),
    ).resolves.toEqual({
      channel: BookingChannel.PUBLIC_PAGE,
      bookingPageId: null,
      bookingWidgetId: null,
    });
    expect(db.bookingPage.findFirst).not.toHaveBeenCalled();
  });

  it('requires a published page reaching the booking location', async () => {
    const { service: attribution, db } = service();
    db.bookingPage.findFirst.mockResolvedValue(null);
    const error = await attribution.resolve('b1', 'page-1', undefined).then(
      () => null,
      (caught: unknown) => caught,
    );
    expect((error as AppException).errorCode).toBe('BOOKING_PAGE_NOT_FOUND');
    expect(db.bookingPage.findFirst).toHaveBeenCalledWith({
      where: {
        id: 'page-1',
        status: BookingChannelStatus.PUBLISHED,
        OR: [
          { locationId: 'b1', location: ACTIVE },
          { locations: { some: { locationId: 'b1', location: ACTIVE } } },
        ],
      },
      select: { id: true },
    });
  });

  it('attributes a published widget', async () => {
    const { service: attribution, db } = service();
    db.bookingWidget.findFirst.mockResolvedValue({
      id: 'widget-1',
    });
    await expect(
      attribution.resolve('b1', undefined, 'widget-1'),
    ).resolves.toEqual({
      channel: BookingChannel.WIDGET,
      bookingPageId: null,
      bookingWidgetId: 'widget-1',
    });
  });
});
