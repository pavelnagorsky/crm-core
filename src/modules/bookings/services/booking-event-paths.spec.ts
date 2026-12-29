import { CancelledBy, DiscountChoiceMode, Prisma } from '@prisma/client';
import {
  inTransaction,
  testDb,
} from '../../../shared/database/transactions/testing/test-database.js';
import { TrafficSource } from '../../booking-traffic/enums/traffic-source.enum.js';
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
import { PreparedBookingCreate } from '../interfaces/prepared-booking-create.interface.js';
import { bookingItemPrices } from '../testing/factories/booking-item-prices.factory.js';
import { booking } from '../testing/factories/booking.factory.js';
import { BookingFixtureOptions } from '../testing/interfaces/booking-fixture-options.interface.js';
import { BookingEventsService } from './booking-events.service.js';
import { BookingStore } from './write/booking-store.service.js';
import { BookingLifecycleService } from './write/booking-lifecycle.service.js';
import { BookingStatusStepWriter } from './write/booking-status-step.writer.js';

/**
 * Every path that changes a visit publishes exactly one event that subscribers syncing to the
 * visit listen to (CLAUDE.md, domain events; docs/refactoring-plan.md, D12).
 */

const actor = { id: 'u1', name: 'Olga', role: AuditActorRole.OWNER };
const stateTypes = BOOKING_STATE_EVENTS.map(({ type }) => type);

function recorder() {
  const publisher = { publish: vi.fn() };
  const locations = {
    getBookingSettings: vi.fn().mockResolvedValue({
      clientChangesEnabled: true,
      clientChangeNoticeMinutes: 0,
    }),
    getLocale: vi.fn().mockResolvedValue({ timezone: 'UTC', currency: 'BYN' }),
    getTerms: vi.fn().mockResolvedValue({ resource: {} }),
    getAutomaticProcessingCutoffs: vi
      .fn()
      .mockResolvedValue(new Map([['biz', null]])),
    acquireActiveOperationLock: vi.fn().mockResolvedValue(true),
    lockActive: vi.fn(),
  };
  const events = new BookingEventsService(
    publisher as never,
    locations as never,
    testDb(),
  );
  const published = () =>
    publisher.publish.mock.calls.map((call) => {
      const [type, input] = call as [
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
    bookingStatusStep: { create: vi.fn() },
    $queryRaw: vi.fn().mockResolvedValue([{ version: 2 }]),
  };
  const db = {
    booking: { findMany: vi.fn().mockResolvedValue([stored]) },
    $transaction: vi.fn(async (run: (client: typeof tx) => unknown) => run(tx)),
  };
  const service = new BookingLifecycleService(
    testDb(db),
    locations as never,
    {
      syncForBooking: vi.fn().mockResolvedValue([]),
      findBookingOrder: vi.fn().mockResolvedValue(null),
    } as never,
    {
      lockUnchangedBooking: vi.fn(),
    } as never,
    events,
    { assertRestorable: vi.fn() } as never,
    { paidAmount: vi.fn() } as never,
    new BookingStatusStepWriter(testDb(db)),
    {} as never,
  );
  const steps = () =>
    tx.bookingStatusStep.create.mock.calls.map(
      (call) => (call[0] as { data: { status: string } }).data.status,
    );
  return { service, tx, published, steps };
}

describe('Every bookings path publishes an event', () => {
  describe('create', () => {
    it.each(Object.values(BookingStatus))(
      'a visit created %s publishes BookingCreated with its status',
      async (status) => {
        const { events, locations, published } = recorder();
        const created = booking({ status });
        const tx = {
          booking: {
            create: vi.fn().mockResolvedValue(created),
            findUniqueOrThrow: vi.fn().mockResolvedValue(created),
          },
          bookingStatusStep: { create: vi.fn() },
          $queryRaw: vi.fn().mockResolvedValue([{ version: 1 }]),
        };
        const orders = {
          syncForBooking: vi.fn(),
          addDraftProductsToBookingOrder: vi.fn(),
        };
        const store = new BookingStore(
          testDb(),
          { nextForLocation: vi.fn().mockResolvedValue(1) } as never,
          orders as never,
          {} as never,
          events,
          new BookingStatusStepWriter(testDb()),
          {} as never,
        );
        const client = {
          id: 'client',
          firstName: 'A',
          lastName: 'B',
          phone: null,
          email: null,
          bannedAt: null,
        };
        const prepared = {
          locationId: 'biz',
          currency: 'BYN',
          attribution: {
            channel: BookingChannel.MANUAL,
            bookingPageId: null,
            bookingWidgetId: null,
          },
          traffic: { source: null, detail: null, touch: null },
          bundleId: null,
          bundleTitle: null,
          startAt: created.startAt,
          endAt: created.endAt,
          status,
          isCustomTime: false,
          notifyClient: true,
          notes: null,
          internalNotes: null,
          certificateCode: null,
          products: [],
          canOverridePrice: false,
          actor,
          creatorStaffId: 'staff-olga',
          paymentPlan: null,
        } as unknown as PreparedBookingCreate;

        await inTransaction(tx, () =>
          store.insert({
            prepared,
            client,
            items: [],
            admission: null,
            promoCode: null,
            request: null,
            session: null,
          }),
        );

        expect(published().map(({ type }) => type)).toEqual([BookingCreated]);
        expect(published()[0].data).toMatchObject({ status });
        // The first step of the path is the creation, by its creator (A6, P1).
        expect(tx.bookingStatusStep.create).toHaveBeenCalledExactlyOnceWith({
          data: {
            bookingId: created.id,
            status,
            at: expect.any(Date),
            actorName: actor.name,
            actorRole: actor.role,
            automatic: false,
          },
        });
        expect(tx.booking.create.mock.calls[0][0].data).toMatchObject({
          createdByUserId: actor.id,
          createdByStaffId: 'staff-olga',
        });
        expect(stateTypes).toContain(BookingCreated.type);
        expect(orders.syncForBooking).toHaveBeenCalledTimes(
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
      [
        string,
        BookingFixtureOptions,
        BookingChange,
        DomainEventType<unknown>,
        boolean,
      ]
    >([
      [
        'moved',
        { ...moved, item: moved },
        BookingChange.TIME,
        BookingRescheduled,
        true,
      ],
      [
        'custom time',
        { isCustomTime: true },
        BookingChange.TIME,
        BookingUpdated,
        true,
      ],
      [
        'master',
        { item: { staffId: 'boris', staffName: 'Boris' } },
        BookingChange.STAFF,
        BookingUpdated,
        true,
      ],
      [
        'services',
        { item: { serviceId: 'coloring' } },
        BookingChange.SERVICES,
        BookingUpdated,
        false,
      ],
      [
        'price recalculated',
        { item: bookingItemPrices('50.00', '10.00') },
        BookingChange.PRICE,
        BookingUpdated,
        false,
      ],
      [
        'custom price',
        { item: { customPrice: new Prisma.Decimal('40.00') } },
        BookingChange.PRICE,
        BookingUpdated,
        true,
      ],
      [
        'discount choice',
        { item: { discountChoice: DiscountChoiceMode.NONE } },
        BookingChange.DISCOUNT,
        BookingUpdated,
        false,
      ],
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
      [
        'promo code',
        { promoCode: 'SPRING' },
        BookingChange.PROMO_CODE,
        BookingUpdated,
        false,
      ],
      [
        'certificate code',
        { certificateCode: 'ABC1234' },
        BookingChange.CERTIFICATE,
        BookingUpdated,
        false,
      ],
      [
        'another group session at the same time',
        { groupSessionId: 'session-2' },
        BookingChange.GROUP_SESSION,
        BookingUpdated,
        false,
      ],
      [
        'client relinked, same snapshot',
        { clientId: 'client-2' },
        BookingChange.CLIENT,
        BookingUpdated,
        false,
      ],
      [
        'contact',
        { clientFirstName: 'Мария' },
        BookingChange.CONTACT,
        BookingUpdated,
        true,
      ],
      [
        'notes',
        { internalNotes: 'VIP' },
        BookingChange.NOTES,
        BookingUpdated,
        true,
      ],
      [
        'source',
        { trafficSource: TrafficSource.VK },
        BookingChange.SOURCE,
        BookingUpdated,
        true,
      ],
    ])(
      '%s publishes with its change; the journal only for fields it shows',
      async (_case, patch, change, type, audited) => {
        const { events, published } = recorder();
        const after = booking(patch);
        const tx = {
          $queryRaw: vi.fn().mockResolvedValue([{ version: 2 }]),
          booking: { findUniqueOrThrow: vi.fn().mockResolvedValue(after) },
        } as never;
        await inTransaction(tx, () => events.edited(booking(), after, actor));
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
      await inTransaction({}, () => events.edited(booking(), booking(), actor));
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
      const { service, published, steps } = lifecycleSetup(
        booking({ status: to, startAt: started }),
      );
      await service.updateStatus(old, actor, { status: to });
      expect(published().map((event) => event.type)).toEqual([type]);
      expect(steps()).toEqual([to]);
      expect(stateTypes).toContain(type.type);
    });

    it('cancel publishes BookingCancelled', async () => {
      const { service, published, steps } = lifecycleSetup(
        booking({ status: BookingStatus.CANCELLED }),
      );
      await service.cancel(booking(), actor, CancelledBy.STAFF, {});
      expect(published().map((event) => event.type)).toEqual([
        BookingCancelled,
      ]);
      expect(steps()).toEqual([BookingStatus.CANCELLED]);
    });

    it('cancel by the client link publishes BookingCancelled and leaves a step', async () => {
      const { service, published, steps } = lifecycleSetup(
        booking({ status: BookingStatus.CANCELLED }),
      );
      await service.cancelByClient(
        booking({ startAt: new Date(Date.now() + 86_400_000) }),
        {},
      );
      expect(published().map((event) => event.type)).toEqual([
        BookingCancelled,
      ]);
      expect(steps()).toEqual([BookingStatus.CANCELLED]);
    });

    it('delete publishes BookingDeleted', async () => {
      const { service, published, steps } = lifecycleSetup(booking());
      await service.delete(booking(), actor);
      expect(published().map((event) => event.type)).toEqual([BookingDeleted]);
      // A deleted visit leaves the lists; its path does not grow.
      expect(steps()).toEqual([]);
    });

    it('auto-completion publishes BookingCompleted', async () => {
      const { service, published, steps } = lifecycleSetup(
        booking({ status: BookingStatus.COMPLETED }),
      );
      await expect(
        service.completeElapsed(new Date('2026-10-01T00:00:00Z')),
      ).resolves.toBe(1);
      expect(published().map((event) => event.type)).toEqual([
        BookingCompleted,
      ]);
      expect(steps()).toEqual([BookingStatus.COMPLETED]);
    });

    it('completion by payment publishes BookingCompleted', async () => {
      const { service, tx, published, steps } = lifecycleSetup(
        booking({ status: BookingStatus.COMPLETED }),
      );
      await inTransaction(tx, () =>
        service.completeInTransaction(booking(), actor),
      );
      expect(published().map((event) => event.type)).toEqual([
        BookingCompleted,
      ]);
      expect(steps()).toEqual([BookingStatus.COMPLETED]);
    });
  });
});
