import { BookingClientNoticeType, BookingStatus, Prisma } from '@prisma/client';
import { BookingNoticeBooking } from '../interfaces/booking-notice-booking.interface.js';
import { defaultClientNotifications } from '../rules/client-notification-defaults.rules.js';
import { BookingNoticePreviewService } from './booking-notice-preview.service.js';

// 13:00 in Minsk.
const WRITTEN = new Date('2026-12-04T10:00:00Z');
const SEND_AT = new Date('2026-12-04T10:02:00Z');
const A = new Date('2026-12-10T10:00:00Z');
const B = new Date('2026-12-11T10:00:00Z');

function written(
  overrides: Partial<BookingNoticeBooking> = {},
): BookingNoticeBooking {
  return {
    locationId: 'l1',
    status: BookingStatus.CONFIRMED,
    startAt: A,
    clientEmail: 'anna@example.com',
    clientPhone: null,
    notifyClient: true,
    updatedAt: WRITTEN,
    ...overrides,
  };
}

const before = {
  status: BookingStatus.CONFIRMED,
  startAt: A,
  servicesTotal: new Prisma.Decimal('40'),
};

function setup(row = defaultClientNotifications('l1')) {
  return new BookingNoticePreviewService(
    { get: vi.fn().mockResolvedValue(row) } as never,
    {
      profile: vi.fn().mockResolvedValue({ timezone: 'Europe/Minsk' }),
    } as never,
  );
}

describe('BookingNoticePreviewService', () => {
  it('a staff creation: the confirmation after the undo window, as the scheduler will write it', async () => {
    await expect(setup().created(written())).resolves.toEqual({
      type: BookingClientNoticeType.CREATED,
      sendAt: SEND_AT,
      fromStartAt: null,
      fromTotal: null,
    });
    await expect(
      setup({
        ...defaultClientNotifications('l1'),
        emailStaffCreated: false,
      }).created(written()),
    ).resolves.toBeNull();
  });

  it('a staff move: the move notice; moving back drops it; an edit without a move keeps it', async () => {
    const preview = setup();
    const moved = await preview.edited(null, before, written({ startAt: B }));
    expect(moved).toEqual({
      type: BookingClientNoticeType.RESCHEDULED,
      sendAt: SEND_AT,
      fromStartAt: A,
      fromTotal: new Prisma.Decimal('40'),
    });
    await expect(
      preview.edited(moved, { ...before, startAt: B }, written({ startAt: A })),
    ).resolves.toBeNull();
    await expect(preview.edited(moved, before, written())).resolves.toBe(moved);
  });

  it('an edit that completed the visit leaves nothing', async () => {
    const created = await setup().created(written());
    await expect(
      setup().edited(
        created,
        before,
        written({ status: BookingStatus.COMPLETED }),
      ),
    ).resolves.toBeNull();
  });
  it('a staff cancellation leaves the cancellation notice after the undo window', async () => {
    const at = new Date('2026-12-04T10:05:00Z');
    await expect(setup().cancelled(null, written(), at)).resolves.toEqual({
      type: BookingClientNoticeType.CANCELLED,
      sendAt: new Date('2026-12-04T10:07:00Z'),
      fromStartAt: null,
      fromTotal: null,
    });
  });

  it('does not tell the client about an unknown creation or a visit that already started', async () => {
    const at = new Date('2026-12-04T10:05:00Z');
    const pendingCreation = {
      type: BookingClientNoticeType.CREATED,
      sendAt: SEND_AT,
      fromStartAt: null,
      fromTotal: null,
    };
    await expect(
      setup().cancelled(pendingCreation, written(), at),
    ).resolves.toBeNull();
    await expect(
      setup().cancelled(
        null,
        written({ startAt: new Date(at.getTime() - 1) }),
        at,
      ),
    ).resolves.toBeNull();
  });
});
