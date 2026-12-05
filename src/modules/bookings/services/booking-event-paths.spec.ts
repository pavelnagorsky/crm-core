import {
  CancelledBy,
  DiscountChoiceMode,
  Prisma,
} from '@prisma/client';
import { TrafficSource } from '../../../shared/traffic/enums/traffic-source.enum.js';
import { AuditActorRole } from '../../audit/enums/audit-actor-role.enum.js';
import { DomainEventType } from '../../domain-events/interfaces/domain-event-type.interface.js';
import type { SettableBookingStatus } from '../constants/settable-booking-statuses.js';
import { BookingChange } from '../enums/booking-change.enum.js';
import { BookingChannel } from '../enums/booking-channel.enum.js';
import { BookingStatus } from '../enums/booking-status.enum.js';
import {
  BOOKING_STATE_EVENTS,
  BookingCancelled,
  BookingCompleted,
  BookingConfirmed,
  BookingCreated,
  BookingDeleted,
  BookingRescheduled,
  BookingRestored,
  BookingStatusChanged,
  BookingUpdated,
} from '../events/booking.events.js';
import { BookingWithItems } from '../interfaces/booking-with-items.interface.js';
import { PreparedBookingReservation } from '../interfaces/prepared-booking-reservation.interface.js';
import { NO_CLIENT_NOTICE } from '../rules/booking-client-notice.rules.js';
import { clientNotificationsStub } from '../testing/client-notifications.stub.js';
import { bookingItemPrices } from '../testing/factories/booking-item-prices.factory.js';
import { booking } from '../testing/factories/booking.factory.js';
import { BookingFixtureOptions } from '../testing/interfaces/booking-fixture-options.interface.js';
import { BookingEventsService } from './booking-events.service.js';
import { BookingReservationService } from './booking-reservation.service.js';
import { BookingLifecycleService } from './write/booking-lifecycle.service.js';

/**
 * Every path that changes a visit publishes exactly one event that subscribers syncing to the
 * visit listen to (CLAUDE.md, domain events; docs/refactoring-plan.md, D12).
 */

const actor = { id: 'u1', name: 'Olga', role: AuditActorRole.OWNER };
const stateTypes = BOOKING_STATE_EVENTS.map(({ type }) => type);

function recorder() {
  const publisher = { publish: vi.fn() };
  const locations = {
    getLocale: vi.fn().mockResolvedValue({ timezone: 'UTC', currency: 'BYN' }),
    getAutomaticProcessingCutoffs: vi
      .fn()
      .mockResolvedValue(new Map([['biz', null]])),
    acquireActiveOperationLock: vi.fn().mockResolvedValue(true),
  };
  const events = new BookingEventsService(
    publisher as never,
    locations as never,
  );
  const published = () =>
    publisher.publish.mock.calls.map((call) => {
      const [, type, input] = call as [
        unknown,
        DomainEventType<unknown>,
        { data: unknown; audit: unknown },
      ];
      return { type, data: input.data, audit: input.audit };
    });
  return { events, locations, published };
}

function lifecycleSetup(stored: BookingWithItems) {
  const { events, locations, published } = recorder();
  const tx = {
    booking: {
      update: vi.fn().mockResolvedValue(stored),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      findUniqueOrThrow: vi.fn().mockResolvedValue(stored),
    },
  };
  const db = {
    booking: { findMany: vi.fn().mockResolvedValue([stored]) },
    $transaction: vi.fn(async (run: (client: typeof tx) => unknown) => run(tx)),
  };
  const service = new BookingLifecycleService(
    db as never,
    { deleteBookingEvents: vi.fn() } as never,
    locations as never,
    {
      recordForCompletedBooking: vi.fn(),
      syncForCompletedBooking: vi.fn(),
      reverseForBooking: vi.fn(),
    } as never,
    {
      syncCompletedBooking: vi.fn(),
      reverseCompletedBookingServices: vi.fn(),
      removeDraftProductsForBooking: vi.fn().mockResolvedValue([]),
      findBookingOrder: vi.fn().mockResolvedValue(null),
    } as never,
    {
      lockUnchangedBooking: vi.fn().mockResolvedValue(NO_CLIENT_NOTICE),
      lockActiveLocation: vi.fn(),
    } as never,
    events,
    { restoreBookingEvents: vi.fn() } as never,
    { cancelPendingForBooking: vi.fn() } as never,
    { paidAmount: vi.fn() } as never,
    clientNotificationsStub() as never,
    { releaseAcquisition: vi.fn() } as never,
  );
  return { service, tx, published };
}

describe('Every bookings path publishes an event', () => {
  describe('create', () => {
    it.each(Object.values(BookingStatus))(
      'a visit created %s publishes BookingCreated with its status',
      async (status) => {
        const { events, locations, published } = recorder();
        const created = booking({ status });
        const tx = {
          booking: { create: vi.fn().mockResolvedValue(created) },
        };
        const orders = {
          syncCompletedBooking: vi.fn(),
          addDraftProductsToBookingOrder: vi.fn(),
        };
        const service = new BookingReservationService(
          { $transaction: vi.fn() } as never,
          locations as never,
          { createBookingEvent: vi.fn() } as never,
          { lockSlots: vi.fn(), assertSlotsAvailable: vi.fn() } as never,
          orders as never,
          {
            recordForCompletedBooking: vi.fn(),
            syncForCompletedBooking: vi.fn(),
          } as never,
          { recordAcquisition: vi.fn() } as never,
          {} as never,
          events,
        );
        const input = {
          locationId: 'biz',
          timezone: 'UTC',
          client: {
            id: 'client',
            firstName: 'A',
            lastName: 'B',
            phone: null,
            email: null,
            bannedAt: null,
          },
          items: [],
          attribution: {
            channel: BookingChannel.MANUAL,
            bookingPageId: null,
            bookingWidgetId: null,
          },
          traffic: { source: null, detail: null, touch: null },
          executionMode: created.executionMode,
          bundleId: null,
          startAt: created.startAt,
          endAt: created.endAt,
          status,
          isCustomTime: false,
          notifyClient: true,
          clientNotice: NO_CLIENT_NOTICE,
          notes: null,
          internalNotes: null,
          products: [],
          actor,
          eventActor: actor,
          currency: 'BYN',
          bundleTitle: null,
        } satisfies PreparedBookingReservation;

        await service.reserve(input, tx as never);

        expect(published().map(({ type }) => type)).toEqual([BookingCreated]);
        expect(published()[0].data).toMatchObject({ status });
        expect(stateTypes).toContain(BookingCreated.type);
        expect(orders.syncCompletedBooking).toHaveBeenCalledTimes(
          status === BookingStatus.COMPLETED ? 1 : 0,
        );
      },
    );
  });

  describe('update and reschedule: one event per kind of change', () => {
    const moved = {
      startAt: new Date('2026-09-25T10:00:00Z'),
      endAt: new Date('2026-09-25T11:00:00Z'),
    };
    it.each<
      [string, BookingFixtureOptions, BookingChange, DomainEventType<unknown>, boolean]
    >([
      ['moved', { ...moved, item: moved }, BookingChange.TIME, BookingRescheduled, true],
      ['custom time', { isCustomTime: true }, BookingChange.TIME, BookingUpdated, true],
      ['master', { item: { staffId: 'boris', staffName: 'Boris' } }, BookingChange.STAFF, BookingUpdated, true],
      ['services', { item: { serviceId: 'coloring' } }, BookingChange.SERVICES, BookingUpdated, false],
      ['price recalculated', { item: bookingItemPrices('50.00', '10.00') }, BookingChange.PRICE, BookingUpdated, false],
      ['custom price', { item: { customPrice: new Prisma.Decimal('40.00') } }, BookingChange.PRICE, BookingUpdated, true],
      ['discount choice', { item: { discountChoice: DiscountChoiceMode.NONE } }, BookingChange.DISCOUNT, BookingUpdated, false],
      [
        'abonement',
        {
          item: {
            abonementAccountId: 'a1',
            abonementCounterId: 'c1',
            abonementVisitPrice: new Prisma.Decimal('45.00'),
          },
        },
        BookingChange.ABONEMENT,
        BookingUpdated,
        false,
      ],
      ['promo code', { promoCode: 'SPRING' }, BookingChange.PROMO_CODE, BookingUpdated, false],
      ['certificate code', { certificateCode: 'ABC1234' }, BookingChange.CERTIFICATE, BookingUpdated, false],
      ['client relinked, same snapshot', { clientId: 'client-2' }, BookingChange.CLIENT, BookingUpdated, false],
      ['contact', { clientFirstName: 'Мария' }, BookingChange.CONTACT, BookingUpdated, true],
      ['notes', { internalNotes: 'VIP' }, BookingChange.NOTES, BookingUpdated, true],
      ['source', { trafficSource: TrafficSource.VK }, BookingChange.SOURCE, BookingUpdated, true],
    ])(
      '%s publishes with its change; the journal only for fields it shows',
      async (_case, patch, change, type, audited) => {
        const { events, published } = recorder();
        await events.edited({} as never, booking(), booking(patch), actor);
        expect(published()).toHaveLength(1);
        const [event] = published();
        expect(event.type).toBe(type);
        expect(stateTypes).toContain(type.type);
        expect((event.data as { changed: BookingChange[] }).changed).toContain(
          change,
        );
        expect(event.audit !== null).toBe(audited);
      },
    );

    it('publishes nothing when the write changed nothing', async () => {
      const { events, published } = recorder();
      await events.edited({} as never, booking(), booking(), actor);
      expect(published()).toHaveLength(0);
    });
  });

  describe('status, cancel, delete, restore, completion', () => {
    const started = new Date('2026-09-24T10:00:00Z');
    it.each<[BookingStatus, SettableBookingStatus, DomainEventType<unknown>]>([
      [BookingStatus.PENDING, BookingStatus.CONFIRMED, BookingConfirmed],
      [BookingStatus.CONFIRMED, BookingStatus.COMPLETED, BookingCompleted],
      [BookingStatus.PENDING, BookingStatus.COMPLETED, BookingCompleted],
      [BookingStatus.CONFIRMED, BookingStatus.NO_SHOW, BookingStatusChanged],
      [BookingStatus.COMPLETED, BookingStatus.CONFIRMED, BookingStatusChanged],
      [BookingStatus.COMPLETED, BookingStatus.NO_SHOW, BookingStatusChanged],
      [BookingStatus.NO_SHOW, BookingStatus.COMPLETED, BookingCompleted],
      [BookingStatus.CANCELLED, BookingStatus.CONFIRMED, BookingRestored],
      [BookingStatus.CANCELLED, BookingStatus.COMPLETED, BookingRestored],
    ])('status %s -> %s publishes one state event', async (from, to, type) => {
      const old = booking({ status: from, startAt: started });
      const { service, published } = lifecycleSetup(
        booking({ status: to, startAt: started }),
      );
      await service.updateStatus(old, actor, { status: to });
      expect(published().map((event) => event.type)).toEqual([type]);
      expect(stateTypes).toContain(type.type);
    });

    it('cancel publishes BookingCancelled', async () => {
      const { service, published } = lifecycleSetup(
        booking({ status: BookingStatus.CANCELLED }),
      );
      await service.cancel(booking(), actor, CancelledBy.STAFF, {});
      expect(published().map((event) => event.type)).toEqual([
        BookingCancelled,
      ]);
    });

    it('delete publishes BookingDeleted', async () => {
      const { service, published } = lifecycleSetup(booking());
      await service.delete(booking(), actor);
      expect(published().map((event) => event.type)).toEqual([BookingDeleted]);
    });

    it('auto-completion publishes BookingCompleted', async () => {
      const { service, published } = lifecycleSetup(
        booking({ status: BookingStatus.COMPLETED }),
      );
      await expect(
        service.completeElapsed(new Date('2026-10-01T00:00:00Z')),
      ).resolves.toBe(1);
      expect(published().map((event) => event.type)).toEqual([
        BookingCompleted,
      ]);
    });

    it('completion by payment publishes BookingCompleted', async () => {
      const { service, tx, published } = lifecycleSetup(
        booking({ status: BookingStatus.COMPLETED }),
      );
      await service.completeInTransaction(booking(), actor, tx as never);
      expect(published().map((event) => event.type)).toEqual([
        BookingCompleted,
      ]);
    });
  });
});
