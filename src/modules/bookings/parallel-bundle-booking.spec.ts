import { bookingAbonementStub } from './testing/booking-abonement.stub.js';
import {
  AnyStaffRule,
  BookingExecutionMode,
  CalendarEventRepeatType,
  CalendarEventType,
  DurationMode,
  Prisma,
  StaffKind,
} from '@prisma/client';
import { testDb } from '../../shared/database/transactions/testing/test-database.js';
import { CalendarEventWithCancellations } from '../calendar/interfaces/calendar-types.interface.js';
import { availabilityServiceOf } from '../calendar/testing/availability-service.testing.js';
import { AuditActorRole } from '../audit/enums/audit-actor-role.enum.js';
import { BookingCommands } from './booking-commands.js';
import { BookingChannel } from './enums/booking-channel.enum.js';
import { bookingCommandsOf } from './testing/factories/booking-commands.factory.js';
import { BookingScheduleRequest } from './interfaces/booking-schedule-request.interface.js';
import { PublicBookingRequestContext } from './interfaces/public-booking-request-context.interface.js';
import { TrafficSource } from '../booking-traffic/enums/traffic-source.enum.js';
import { BookingSelectionService } from './services/booking-selection.service.js';
import { BookingSchedulingService } from './services/booking-scheduling.service.js';
import { BookingStaffLoadService } from './services/booking-staff-load.service.js';
import { BookingSetupService } from './services/setup/booking-setup.service.js';
import { StaffSelectionMode } from './enums/staff-selection-mode.enum.js';
import { BookingLineStaffSource } from './enums/booking-line-staff-source.enum.js';
import { BookingCalendarReadService } from './services/read/booking-calendar-read.service.js';
import { createBillingFacadeStub } from '../billing/testing/billing-facade.stub.js';
import { PricingFacade } from '../pricing/pricing.facade.js';
import { PricingMode } from '../pricing/enums/pricing-mode.enum.js';
import { PricingSnapshotService } from '../pricing/services/pricing-snapshot.service.js';
import { ReadConsistency } from '../../shared/cache/enums/read-consistency.enum.js';
import { phoneGuardStub } from './testing/phone-guard.stub.js';
import { pricingContextStub } from '../pricing/testing/pricing-context.stub.js';
import { loyaltyStub } from './testing/loyalty.stub.js';
import { clientNotificationsStub } from './testing/client-notifications.stub.js';
import { locationTerms } from '../location/terms/rules/location-terms.rules.js';

const TERMS_SOURCE = {
  businessType: null,
  personTerm: null,
  resourceTerm: null,
};

/** The staff and prices booking creation assigns. */
async function teamOf(
  scheduling: BookingSchedulingService,
  request: BookingScheduleRequest,
) {
  return (await scheduling.schedule(request)).items;
}

function setup() {
  const services = [
    {
      id: 'a',
      title: 'A',
      durationMode: DurationMode.FIXED,
      durationMinutes: 60,
      durationMinMinutes: null,
      durationMaxMinutes: null,
      durationStepMinutes: null,
      performerKind: StaffKind.PERSON,
      maxPartySize: null,
      peopleMax: null,
      peopleIncluded: null,
      extraPersonPrice: null,
      bufferMinutes: 10,
      price: new Prisma.Decimal(60),
    },
    {
      id: 'b',
      title: 'B',
      durationMode: DurationMode.FIXED,
      durationMinutes: 90,
      durationMinMinutes: null,
      durationMaxMinutes: null,
      durationStepMinutes: null,
      performerKind: StaffKind.PERSON,
      maxPartySize: null,
      peopleMax: null,
      peopleIncluded: null,
      extraPersonPrice: null,
      bufferMinutes: 0,
      price: new Prisma.Decimal(90),
    },
  ];
  const bundle = {
    id: 'bundle',
    title: 'AB',
    executionMode: BookingExecutionMode.PARALLEL,
    pricingMode: 'FIXED',
    fixedPrice: new Prisma.Decimal(120),
    items: services.map((service) => ({ serviceId: service.id, service })),
  };
  const directory = [
    {
      id: 'x',
      name: 'X',
      staffServices: [{ serviceId: 'a' }, { serviceId: 'b' }],
    },
    { id: 'y', name: 'Y', staffServices: [{ serviceId: 'a' }] },
  ];
  const shifts = () =>
    directory.map((member) => ({
      staffId: member.id,
      date: '2026-11-10',
      startMinute: 540,
      endMinute: 1080,
    }));
  const staff = {
    listActiveWithServices: vi.fn(async () => directory),
    listOnlineWithServices: vi.fn(async () => directory),
    namesByIds: vi.fn(
      async (ids: string[]) =>
        new Map(
          directory
            .filter((member) => ids.includes(member.id))
            .map((member) => [member.id, member.name]),
        ),
    ),
    resolveStaffForService: vi.fn(
      async (_location: string, serviceId: string, id?: string) =>
        directory.filter(
          (member) =>
            (!id || id === member.id) &&
            member.staffServices.some((skill) => skill.serviceId === serviceId),
        ),
    ),
    findById: vi.fn(async (id: string) =>
      directory.find((member) => member.id === id)!,
    ),
    // Personal prices the price engine sees; a test may set some.
    listPricingProfiles: vi.fn(
      async (): Promise<
        {
          id: string;
          name: string;
          priceLevelId: string | null;
          servicePrices: { serviceId: string; price: Prisma.Decimal }[];
        }[]
      > => [],
    ),
  };
  // Booking items the calendar sees as taken time; a test may add one.
  const booked: { id: string; staffId: string; startAt: Date; endAt: Date }[] =
    [];
  const blockingEvents: CalendarEventWithCancellations[] = [
    {
      id: 'block-y',
      locationId: 'location',
      staffId: 'y',
      type: CalendarEventType.BLOCK,
      repeatType: CalendarEventRepeatType.NONE,
      startDateTime: new Date('2026-11-10T11:15:00Z'),
      endDateTime: new Date('2026-11-10T18:00:00Z'),
      reason: null,
      title: null,
      notes: null,
      daysMask: null,
      repeatUntil: null,
      createdByUserId: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      cancelledOccurrences: [],
    },
  ];
  const location = {
    timezone: 'UTC',
    currency: 'BYN',
    brandId: 'brand',
    bookingVisibility: 'PUBLIC',
    advanceBookingWindowDays: 30,
    slotIntervalMinutes: 30,
    minimumBookingNoticeMinutes: 0,
    anyStaffRule: AnyStaffRule.CHEAPER_AND_FREER,
  };
  const locations = {
    findById: vi.fn(async () => location),
    getLocale: vi.fn(async () => location),
    getBookingSettings: vi.fn(async () => location),
    findPriceRoundingStep: vi.fn(async () => '1.00'),
    acquireActiveOperationLock: vi.fn(async () => true),
    lockActive: vi.fn(),
  };
  // Bundles the price engine sees; a test may add one to price it.
  const bundles = [bundle];
  const catalog = {
    resolveBundleForBooking: vi.fn(async () => bundle),
    resolveBundleForAvailability: vi.fn(async () => bundle),
    resolveServicesForBooking: vi.fn(async (_location: string, ids: string[]) =>
      ids.map((id) => services.find((service) => service.id === id)!),
    ),
    loadForBooking: vi.fn(async () => ({ services, bundles: [bundle] })),
    loadCatalogSnapshot: vi.fn(
      async (_locationId: string, _consistency: ReadConsistency) => ({
        categories: [],
        services: [
          ...new Map(
            bundles
              .flatMap((item) => item.items)
              .map(({ service }) => [service.id, service]),
          ).values(),
        ],
        bundles,
      }),
    ),
  };
  const pricing = new PricingFacade(
    new PricingSnapshotService(
      catalog as never,
      {
        listLevels: vi.fn(async () => []),
        listLevelPrices: vi.fn(async () => []),
      } as never,
      { listForSnapshot: vi.fn(async () => []) } as never,
      { listForSnapshot: vi.fn(async () => []) } as never,
      staff as never,
      { listPriced: vi.fn(async () => []) } as never,
      locations as never,
      {
        getOrLoad: (_cache: unknown, _key: unknown, load: () => unknown) =>
          load(),
      } as never,
    ),
    pricingContextStub(),
  );
  const orders = {};
  const db = {
    bookingItem: { groupBy: vi.fn(async () => []) },
    $queryRaw: vi.fn(
      async (): Promise<{ staffId: string; lastAssignedAt: Date }[]> => [],
    ),
    calendarEvent: {
      findMany: vi.fn(async () => blockingEvents),
      create: vi.fn(),
    },
    booking: {
      create: vi.fn(async (args) => ({
        id: 'booking',
        ...args.data,
        items: args.data.items.create,
      })),
    },
    $executeRaw: vi.fn(),
    $transaction: vi.fn(async (callback) => callback(db)),
  };
  const availability = availabilityServiceOf({
    db,
    staff,
    schedule: { effectiveShifts: vi.fn(async () => shifts()) },
    locations,
    catalog,
    occupancy: { listBooked: vi.fn(async () => booked) },
  });
  const calendar = {
    freeStaffByLine: vi.fn(availability.freeStaffByLine.bind(availability)),
    findUnavailableSlot: vi.fn(
      availability.findUnavailableSlot.bind(availability),
    ),
    lineEnds: vi.fn(availability.lineEnds.bind(availability)),
  };
  const scheduling = new BookingSchedulingService(
    staff as never,
    calendar as never,
    pricing,
    new BookingStaffLoadService(testDb(db), {
      listHeld: vi.fn(async () => []),
    } as never),
  );
  const selection = new BookingSelectionService(
    locations as never,
    catalog as never,
    orders as never,
    pricing,
    {} as never,
    scheduling,
    staff as never,
    bookingAbonementStub(),
    {} as never,
    {} as never,
    {} as never,
  );
  const clients = {
    resolveForBooking: vi.fn(),
    findByPhoneForBooking: vi.fn(async () => null),
  };
  const create = bookingCommandsOf({
    db,
    clients,
    locations,
    selection,
    scheduling,
    calendar,
    pricing,
    orders: {},
    events: { created: vi.fn() } as never,
    phoneGuard: phoneGuardStub(),
    loyalty: loyaltyStub(),
    abonements: bookingAbonementStub(),
    billing: createBillingFacadeStub(),
    limiter: { assertAllowed: vi.fn() },
  });
  const resolve = new BookingSetupService(
    catalog as never,
    staff as never,
    {} as never,
    locations as never,
    selection,
    scheduling,
    createBillingFacadeStub(),
    pricing,
    {
      listForBookingSetup: vi
        .fn()
        .mockResolvedValue({ promotions: [], hasPromoCodes: false }),
    } as never,
  );
  const request = {
    locationId: 'location',
    bundleId: 'bundle',
    services: services.map((service) => ({
      ...service,
      stage: 0,
      clientShare: true,
      people: 1,
    })),
    // A new session per read: the book is loaded when the request is priced.
    get pricing() {
      return pricing.open('location', PricingMode.STORE);
    },
    pricingContext: null,
    startAt: new Date('2026-11-10T10:00:00Z'),
    timezone: 'UTC',
    manualItems: [],
    customEndAt: null,
    staffRule: AnyStaffRule.CHEAPER_AND_FREER as AnyStaffRule,
  };
  return {
    services,
    bundle,
    bundles,
    catalog,
    directory,
    staff,
    calendar,
    db,
    scheduling,
    selection,
    create,
    resolve,
    clients,
    availability,
    blockingEvents,
    booked,
    location,
    request,
  };
}

describe('Parallel bundle booking', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-01T00:00:00Z'));
  });
  afterEach(() => vi.useRealTimers());

  it('finds the full team in the greedy trap and uses each service interval including its buffer', async () => {
    const { scheduling, request, db, calendar } = setup();
    const items = await teamOf(scheduling, request);
    expect(items.map((item) => [item.serviceId, item.staffId])).toEqual([
      ['a', 'y'],
      ['b', 'x'],
    ]);
    expect(items.map((item) => item.startAt)).toEqual([
      request.startAt,
      request.startAt,
    ]);
    expect(items.map((item) => item.endAt.toISOString())).toEqual([
      '2026-11-10T11:10:00.000Z',
      '2026-11-10T11:30:00.000Z',
    ]);
    // One read of the day for the choice of the team, however many services, and one for the ends.
    expect(db.calendarEvent.findMany).toHaveBeenCalledTimes(2);
    expect(db.bookingItem.groupBy).toHaveBeenCalledTimes(1);
  });

  it.each(
    [
      [],
      [{ serviceId: 'b', staffId: 'x' }],
      [
        { serviceId: 'b', staffId: 'x' },
        { serviceId: 'a', staffId: null },
      ],
      [
        { serviceId: 'b', staffId: 'x' },
        { serviceId: 'a', staffId: 'y' },
      ],
    ].map((staffAssignments) => ({ staffAssignments })),
  )(
    'resolves automatic, partial and reversed explicit assignments: %j',
    async ({ staffAssignments }) => {
      const { scheduling, request } = setup();
      expect(
        (await teamOf(scheduling, { ...request, staffAssignments })).map(
          (item) => item.staffId,
        ),
      ).toEqual(['y', 'x']);
    },
  );

  it.each([
    [{ requestedStaffId: 'x' }, 'BOOKING_STAFF_ASSIGNMENT_INVALID'],
    [
      { staffAssignments: [{ serviceId: 'other', staffId: 'x' }] },
      'BOOKING_STAFF_ASSIGNMENT_INVALID',
    ],
    [
      { staffAssignments: [{ serviceId: 'a' }, { serviceId: 'a' }] },
      'BOOKING_STAFF_ASSIGNMENT_INVALID',
    ],
    [
      {
        staffAssignments: [
          { serviceId: 'a', staffId: 'x' },
          { serviceId: 'b', staffId: 'x' },
        ],
      },
      'BOOKING_STAFF_ASSIGNMENT_OVERLAP',
    ],
    [
      { staffAssignments: [{ serviceId: 'b', staffId: 'y' }] },
      'BOOKING_STAFF_NOT_FOUND',
    ],
    [
      { staffAssignments: [{ serviceId: 'a', staffId: 'other-location' }] },
      'BOOKING_STAFF_NOT_FOUND',
    ],
  ])('rejects invalid constraints %j', async (constraint, code) => {
    const { scheduling, request } = setup();
    await expect(
      teamOf(scheduling, { ...request, ...constraint }),
    ).rejects.toMatchObject({ errorCode: code });
  });

  it('offers a slot and creates a single fixed-price booking with two events and the previewed team', async () => {
    const { availability, resolve, create, db, calendar, clients, catalog } =
      setup();
    const days = await availability.getManualAvailableSlots('location', {
      bundleId: 'bundle',
      from: '2026-11-10',
      to: '2026-11-10',
    });
    expect(days[0].slots).toContainEqual({ time: '10:00' });
    const preview = await resolve.resolveBookingSelection('location', {
      bundleId: 'bundle',
      startAt: '2026-11-10T10:00:00',
    });
    // The preview is only shown: it reads the cached snapshot, which fills itself from fresh sources.
    expect(
      catalog.loadCatalogSnapshot.mock.calls.every(
        ([, consistency]) => consistency === ReadConsistency.FRESH,
      ),
    ).toBe(true);
    expect(
      preview.resolvedItems.map((item) => item.chargedPrice.toFixed(2)),
    ).toEqual(['48.00', '72.00']);
    catalog.loadCatalogSnapshot.mockClear();
    expect(preview.staffSelection).toBe(StaffSelectionMode.PER_SERVICE);
    expect(preview.canAssignStaff).toBe(true);
    expect(
      preview.staffByService.map((item) => item.availableStaff.length),
    ).toEqual([2, 1]);
    expect(clients.resolveForBooking).not.toHaveBeenCalled();
    const result = await create.createManual(
      'location',
      {
        bundleId: 'bundle',
        startAt: '2026-11-10T10:00:00',
        anonymous: true,
        firstName: '',
        phone: '',
        staffAssignments: preview.resolvedItems.map(
          ({ serviceId, staffId }) => ({ serviceId, staffId }),
        ),
      },
      { name: 'Admin', role: AuditActorRole.OWNER },
    );
    expect(db.booking.create).toHaveBeenCalledTimes(1);
    expect(calendar.findUnavailableSlot).toHaveBeenCalledTimes(1);
    expect(db.calendarEvent.create).not.toHaveBeenCalled();
    expect(result.bundleId).toBe('bundle');
    expect(result.partySize).toBe(1);
    expect(result.items.map((item) => item.stage)).toEqual([0, 0]);
    expect(result.items.map((item) => item.chargedPrice.toString())).toEqual([
      '48',
      '72',
    ]);
    // The booking stores its prices: they are read fresh, every layer is the bundle share.
    expect(catalog.loadCatalogSnapshot.mock.calls).toEqual([
      ['location', ReadConsistency.FRESH],
    ]);
    const createdItems = db.booking.create.mock.calls[0][0].data.items
      .create as {
      basePrice: Prisma.Decimal;
      staffPrice: Prisma.Decimal;
      listPrice: Prisma.Decimal;
      discountTotal: Prisma.Decimal;
      chargedPrice: Prisma.Decimal;
      customPrice: Prisma.Decimal | null;
      priceAdjustments: { create: unknown[] };
    }[];
    expect(
      createdItems.map((item) => ({
        basePrice: item.basePrice.toFixed(2),
        staffPrice: item.staffPrice.toFixed(2),
        listPrice: item.listPrice.toFixed(2),
        discountTotal: item.discountTotal.toFixed(2),
        chargedPrice: item.chargedPrice.toFixed(2),
        customPrice: item.customPrice,
        priceAdjustments: item.priceAdjustments,
      })),
    ).toEqual(
      ['48.00', '72.00'].map((share) => ({
        basePrice: share,
        staffPrice: share,
        listPrice: share,
        discountTotal: '0.00',
        chargedPrice: share,
        customPrice: null,
        priceAdjustments: { create: [] },
      })),
    );
    expect(result.items.map((item) => item.staffId)).toEqual(['y', 'x']);
    expect(result.endAt.toISOString()).toBe('2026-11-10T11:30:00.000Z');
    expect(db.calendarEvent.create).not.toHaveBeenCalled();
    const read = new BookingCalendarReadService(
      testDb({
        bookingItem: {
          findMany: vi.fn(async () =>
            result.items.map((item, index) => ({
              ...item,
              id: `item-${index}`,
              booking: result,
              service: { durationMode: 'FIXED' },
            })),
          ),
        },
        booking: { findMany: vi.fn(async () => []) },
      }),
      { summaries: vi.fn(async () => new Map()) } as never,
      clientNotificationsStub() as never,
      { getTerms: vi.fn(async () => locationTerms(TERMS_SOURCE)) } as never,
    );
    const feed = await read.listForCalendar(
      'location',
      result.startAt,
      result.endAt,
    );
    expect(
      feed.map((card) => ({
        entityId: card.entityId,
        staffId: card.staffId,
        price: card.price,
        startAt: card.startAt,
        endAt: card.endAt,
      })),
    ).toEqual(
      result.items.map((item) => ({
        entityId: result.id,
        staffId: item.staffId,
        price: item.chargedPrice.toFixed(2),
        startAt: item.startAt,
        endAt: item.endAt,
      })),
    );
  });

  it('returns no slots without a complete team even when one master knows both services', async () => {
    const { availability, directory, scheduling, request, resolve } = setup();
    directory.pop();
    expect(
      await availability.getManualAvailableSlots('location', {
        bundleId: 'bundle',
        from: '2026-11-10',
        to: '2026-11-10',
      }),
    ).toEqual([]);
    expect(
      (
        await resolve.resolveBookingSelection('location', {
          bundleId: 'bundle',
        })
      ).canAssignStaff,
    ).toBe(false);
    await expect(teamOf(scheduling, request)).rejects.toMatchObject({
      errorCode: 'BOOKING_NO_STAFF_AVAILABLE',
    });
  });

  it.each(
    ['UTC', 'Europe/Minsk'].flatMap((timezone) => [
      { timezone, staffAssignments: [] },
      { timezone, staffAssignments: [{ serviceId: 'b', staffId: 'x' }] },
      {
        timezone,
        staffAssignments: [
          { serviceId: 'a', staffId: 'y' },
          { serviceId: 'b', staffId: 'x' },
        ],
      },
    ]),
  )(
    'agrees on public slots, manual slots and every preview: %j',
    async ({ timezone, staffAssignments }) => {
      const { availability, resolve, location } = setup();
      location.timezone = timezone;
      const selection = { bundleId: 'bundle', staffAssignments };
      const days = await availability.getManualAvailableSlots('location', {
        ...selection,
        from: '2026-11-10',
        to: '2026-11-10',
      });
      expect(days.length).toBe(1);
      const offers = await availability.getPublicSlotOffers(
        'location',
        selection,
      );
      expect(
        offers.days.map((day) => ({
          date: day.date,
          slots: day.slots.map(({ time }) => ({ time })),
        })),
      ).toEqual(days);
      for (const { time } of days[0].slots) {
        const preview = await resolve.resolveBookingSelection('location', {
          ...selection,
          startAt: `2026-11-10T${time}:00`,
        });
        expect(preview.resolvedItems.map((item) => item.staffId)).toEqual([
          'y',
          'x',
        ]);
        expect(
          preview.resolvedItems.map(
            (item) => (item.endAt.getTime() - item.startAt.getTime()) / 60000,
          ),
        ).toEqual([70, 90]);
      }
    },
  );

  it.each([
    { blockedFrom: '11:10', available: true },
    { blockedFrom: '11:09', available: false },
  ])(
    'respects the service buffer and exact block boundary: %j',
    async ({ blockedFrom, available }) => {
      const { availability, resolve, blockingEvents } = setup();
      blockingEvents[0].startDateTime = new Date(
        `2026-11-10T${blockedFrom}:00Z`,
      );
      const days = await availability.getManualAvailableSlots('location', {
        bundleId: 'bundle',
        from: '2026-11-10',
        to: '2026-11-10',
      });
      expect(days[0].slots.some((slot) => slot.time === '10:00')).toBe(
        available,
      );
      const preview = resolve.resolveBookingSelection('location', {
        bundleId: 'bundle',
        startAt: '2026-11-10T10:00:00',
      });
      if (available)
        await expect(preview).resolves.toMatchObject({ canAssignStaff: true });
      else
        await expect(preview).rejects.toMatchObject({
          errorCode: 'BOOKING_NO_STAFF_AVAILABLE',
        });
    },
  );

  it('applies a location-wide block to the entire team in slots and preview', async () => {
    const { availability, resolve, blockingEvents } = setup();
    blockingEvents[0].staffId = null;
    blockingEvents[0].startDateTime = new Date('2026-11-10T09:00:00Z');
    expect(
      await availability.getManualAvailableSlots('location', {
        bundleId: 'bundle',
        from: '2026-11-10',
        to: '2026-11-10',
      }),
    ).toEqual([]);
    await expect(
      resolve.resolveBookingSelection('location', {
        bundleId: 'bundle',
        startAt: '2026-11-10T10:00:00',
      }),
    ).rejects.toMatchObject({ errorCode: 'BOOKING_NO_STAFF_AVAILABLE' });
  });

  it('fails the transactional re-check after a preview without writing a booking', async () => {
    const { resolve, create, db, booked } = setup();
    const preview = await resolve.resolveBookingSelection('location', {
      bundleId: 'bundle',
      startAt: '2026-11-10T10:00:00',
    });
    db.$transaction.mockImplementationOnce(async (callback) => {
      booked.push({
        id: 'concurrent-booking',
        staffId: 'x',
        startAt: new Date('2026-11-10T10:00:00Z'),
        endAt: new Date('2026-11-10T11:00:00Z'),
      });
      return callback(db);
    });
    await expect(
      create.createManual(
        'location',
        {
          bundleId: 'bundle',
          startAt: '2026-11-10T10:00:00',
          anonymous: true,
          firstName: '',
          phone: '',
          staffAssignments: preview.resolvedItems.map(
            ({ serviceId, staffId }) => ({ serviceId, staffId }),
          ),
        },
        { name: 'Admin', role: AuditActorRole.OWNER },
      ),
    ).rejects.toMatchObject({
      errorCode: 'BOOKING_SLOT_UNAVAILABLE',
      status: 409,
    });
    expect(db.calendarEvent.create).not.toHaveBeenCalled();
    expect(db.booking.create).not.toHaveBeenCalled();
  });

  it('preserves bundle price protection and legacy manual staff choices', async () => {
    const { selection, scheduling, request } = setup();
    await expect(
      selection.resolveForBooking(
        'location',
        {
          bundleId: 'bundle',
          items: [{ serviceId: 'a', customPrice: '1' }],
        },
        true,
      ),
    ).rejects.toMatchObject({ errorCode: 'BOOKING_SELECTION_CONFLICT' });
    const items = await teamOf(scheduling, {
      ...request,
      manualItems: [
        { serviceId: 'a', staffId: 'y' },
        { serviceId: 'b', staffId: 'x' },
      ],
    });
    expect(items.map((item) => item.staffId)).toEqual(['y', 'x']);
    await expect(
      teamOf(scheduling, {
        ...request,
        manualItems: [{ serviceId: 'a', staffId: 'y' }],
        staffAssignments: [{ serviceId: 'a', staffId: 'x' }],
      }),
    ).rejects.toMatchObject({ errorCode: 'BOOKING_STAFF_ASSIGNMENT_CONFLICT' });
  });

  it('keeps the manual parallel end and still requires distinct staff', async () => {
    const { scheduling, request } = setup();
    const customEndAt = new Date('2026-11-10T11:00:00Z');
    const items = await teamOf(scheduling, {
      ...request,
      customEndAt,
    });
    expect(items.map((item) => item.endAt)).toEqual([customEndAt, customEndAt]);
    expect(new Set(items.map((item) => item.staffId)).size).toBe(2);
  });

  it('preserves separate legacy item assignments when the same service is booked twice', async () => {
    const { scheduling, request } = setup();
    const items = await teamOf(scheduling, {
      ...request,
      // Manual items are never a bundle: selection rejects a bundle with items.
      bundleId: null,
      services: [request.services[0], request.services[0]],
      manualItems: [
        { serviceId: 'a', staffId: 'x' },
        { serviceId: 'a', staffId: 'y' },
      ],
    });
    expect(items.map((item) => item.staffId)).toEqual(['x', 'y']);
  });

  it('keeps the less-loaded available staff preferences when a full team can use them', async () => {
    const { scheduling, request, directory, db } = setup();
    directory.push({ id: 'z', name: 'Z', staffServices: [{ serviceId: 'b' }] });
    db.bookingItem.groupBy.mockResolvedValue([
      { staffId: 'y', startAt: request.startAt, _count: { id: 100 } },
      { staffId: 'z', startAt: request.startAt, _count: { id: 1 } },
    ] as never);
    expect(
      (await teamOf(scheduling, request)).map((item) => item.staffId),
    ).toEqual(['x', 'z']);
  });

  // Largest remainder: each share is the floor of its exact part, the leftover cents go to
  // the largest remainders, earlier lines first. Rounding every share up and giving the last
  // line the rest made it negative (0.03 over six: 0.01 x 5 and -0.02).
  it.each([
    {
      fixedPrice: '0.03',
      prices: ['10.00', '10.00', '10.00', '10.00', '10.00', '10.00'],
      shares: ['0.01', '0.01', '0.01', '0.00', '0.00', '0.00'],
    },
    {
      fixedPrice: '100.00',
      prices: ['10.00', '10.00', '10.00'],
      shares: ['33.34', '33.33', '33.33'],
    },
    {
      fixedPrice: '10.00',
      prices: ['0.01', '0.02', '29.97'],
      shares: ['0.00', '0.01', '9.99'],
    },
    {
      fixedPrice: '0.10',
      prices: ['0.00', '0.00', '0.00'],
      shares: ['0.04', '0.03', '0.03'],
    },
    {
      fixedPrice: '120.00',
      prices: ['60.00', '90.00'],
      shares: ['48.00', '72.00'],
    },
  ])(
    'splits a fixed bundle price into non-negative shares that add up to it: $fixedPrice over $prices',
    async ({ fixedPrice, prices, shares }) => {
      const { selection, catalog, bundles, bundle } = setup();
      const tiny = {
        ...bundle,
        id: 'tiny',
        fixedPrice: new Prisma.Decimal(fixedPrice),
        items: prices.map((price, index) => ({
          serviceId: `tiny-${index}`,
          service: {
            id: `tiny-${index}`,
            title: `Tiny ${index}`,
            durationMode: DurationMode.FIXED,
            durationMinutes: 30,
            durationMinMinutes: null,
            durationMaxMinutes: null,
            durationStepMinutes: null,
            performerKind: StaffKind.PERSON,
            maxPartySize: null,
            peopleMax: null,
            peopleIncluded: null,
            extraPersonPrice: null,
            bufferMinutes: 0,
            price: new Prisma.Decimal(price),
          },
        })),
      };
      bundles.push(tiny);
      catalog.resolveBundleForBooking.mockResolvedValueOnce(tiny);

      const result = await selection.price('location', { bundleId: 'tiny' });

      expect(result.items.map((item) => item.lineTotal.toFixed(2))).toEqual(
        shares,
      );
      expect(result.items.every((item) => item.lineTotal.gte(0))).toBe(true);
      expect(result.serviceTotal.toFixed(2)).toBe(
        new Prisma.Decimal(fixedPrice).toFixed(2),
      );
      expect(catalog.loadCatalogSnapshot.mock.calls).toEqual([
        ['location', ReadConsistency.FRESH],
      ]);
    },
  );
});

describe('Price-dependent staff assignment', () => {
  /** Service "a" is done by both staff; x asks 70, y asks 50. Both are free at the start. */
  function priced(staffRule: AnyStaffRule) {
    const context = setup();
    context.staff.listPricingProfiles.mockResolvedValue([
      {
        id: 'x',
        name: 'X',
        priceLevelId: null,
        servicePrices: [{ serviceId: 'a', price: new Prisma.Decimal(70) }],
      },
      {
        id: 'y',
        name: 'Y',
        priceLevelId: null,
        servicePrices: [{ serviceId: 'a', price: new Prisma.Decimal(50) }],
      },
    ]);
    const request = {
      ...context.request,
      bundleId: null,
      services: [context.request.services[0]],
      staffRule,
    };
    return { ...context, request };
  }

  it.each([
    [AnyStaffRule.CHEAPER_AND_FREER, 'y', '50.00'],
    [AnyStaffRule.PRICIER, 'x', '70.00'],
  ])(
    'under %s takes the free staff member %s and prices the item with them',
    async (staffRule, staffId, price) => {
      const { scheduling, request } = priced(staffRule);
      const [item] = await teamOf(scheduling, request);
      expect(item.staffId).toBe(staffId);
      expect(item.staffPrice.toFixed(2)).toBe(price);
      expect(item.chargedPrice.toFixed(2)).toBe(price);
      expect(item.basePrice.toFixed(2)).toBe('60.00');
    },
  );

  it('ranks by day load before price under LESS_LOADED', async () => {
    const { scheduling, request, db } = priced(AnyStaffRule.LESS_LOADED);
    db.bookingItem.groupBy.mockResolvedValue([
      { staffId: 'y', startAt: request.startAt, _count: { id: 3 } },
    ] as never);
    const [item] = await teamOf(scheduling, request);
    expect(item.staffId).toBe('x');
  });

  it('gives the booking to whoever waited longest under ROUND_ROBIN', async () => {
    const { scheduling, request, db } = priced(AnyStaffRule.ROUND_ROBIN);
    db.$queryRaw.mockResolvedValue([
      { staffId: 'x', lastAssignedAt: new Date('2026-11-05T10:00:00Z') },
      { staffId: 'y', lastAssignedAt: new Date('2026-11-08T10:00:00Z') },
    ]);
    const [item] = await teamOf(scheduling, request);
    expect(item.staffId).toBe('x');
    expect(db.$queryRaw).toHaveBeenCalledTimes(1);
  });

  it('does not read booking history for rules that ignore it', async () => {
    const { scheduling, request, db } = priced(AnyStaffRule.CHEAPER_AND_FREER);
    await teamOf(scheduling, request);
    expect(db.$queryRaw).not.toHaveBeenCalled();
  });

  it('keeps an explicitly chosen staff member whatever the rule prefers', async () => {
    const { scheduling, request } = priced(AnyStaffRule.CHEAPER_AND_FREER);
    const [item] = await teamOf(scheduling, {
      ...request,
      requestedStaffId: 'x',
    });
    expect(item.staffId).toBe('x');
    expect(item.staffPrice.toFixed(2)).toBe('70.00');
  });

  it('loads one price snapshot for ranking and the quote', async () => {
    const { scheduling, request, catalog } = priced(
      AnyStaffRule.CHEAPER_AND_FREER,
    );
    await teamOf(scheduling, request);
    expect(catalog.loadCatalogSnapshot).toHaveBeenCalledTimes(1);
  });

  it('prices a preview with the chosen staff member', async () => {
    const { selection, catalog } = priced(AnyStaffRule.CHEAPER_AND_FREER);
    const price = (dto: object) =>
      selection
        .price('location', { serviceIds: ['a'], ...dto })
        .then((result) => result.serviceTotal.toFixed(2));
    // No staff member chosen: the one the rule gives (y), not the base price.
    expect(await price({})).toBe('50.00');
    expect(await price({ staffId: 'x' })).toBe('70.00');
    expect(
      await price({ staffAssignments: [{ serviceId: 'a', staffId: 'y' }] }),
    ).toBe('50.00');
    expect(await price({ items: [{ serviceId: 'a', staffId: 'y' }] })).toBe(
      '50.00',
    );
    expect(catalog.loadCatalogSnapshot).toHaveBeenCalled();
  });
});

describe('Any staff: the price preview and creation agree', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-01T00:00:00Z'));
  });
  afterEach(() => vi.useRealTimers());

  /** Service "a" (base 60) by x (personal 70) and y (personal 52); y is blocked from 11:15. */
  function anyStaff() {
    const context = setup();
    context.staff.listPricingProfiles.mockResolvedValue([
      {
        id: 'x',
        name: 'X',
        priceLevelId: null,
        servicePrices: [{ serviceId: 'a', price: new Prisma.Decimal(70) }],
      },
      {
        id: 'y',
        name: 'Y',
        priceLevelId: null,
        servicePrices: [{ serviceId: 'a', price: new Prisma.Decimal(52) }],
      },
    ]);
    return context;
  }
  const actor = { name: 'Admin', role: AuditActorRole.OWNER };
  const preview = (
    selection: BookingSelectionService,
    dto: Record<string, unknown>,
  ) =>
    selection.price(
      'location',
      { serviceIds: ['a'], ...dto },
      { cabinet: true },
    );
  /** The manual booking the dialog saves for the preview it showed. */
  const save = (
    create: BookingCommands,
    startAt: string,
    shown: Awaited<ReturnType<typeof preview>>,
  ) =>
    create.createManual(
      'location',
      {
        serviceIds: ['a'],
        startAt,
        anonymous: true,
        firstName: '',
        phone: '',
        preferredStaffIds: shown.items.map((line) => line.staffId!),
        expectedTotal: shown.serviceTotal.toFixed(2),
      },
      actor,
    );

  it('prices the line with the staff member creation assigns (CHEAPER_AND_FREER, personal price)', async () => {
    const { selection, create } = anyStaff();
    const startAt = '2026-11-10T10:00:00';
    const shown = await preview(selection, { startAt });
    expect(
      shown.items.map((line) => [
        line.staffId,
        line.staffName,
        line.staffSource,
      ]),
    ).toEqual([['y', 'Y', BookingLineStaffSource.ASSIGNED]]);
    expect(shown.serviceTotal.toFixed(2)).toBe('52.00');
    const booking = await save(create, startAt, shown);
    expect(
      booking.items.map((item) => [item.staffId, item.chargedPrice.toFixed(2)]),
    ).toEqual([['y', '52.00']]);
  });

  it('skips a staff member who is busy at the start, as creation does', async () => {
    const { selection, create } = anyStaff();
    // y is blocked from 11:15, the visit runs 11:00-12:10.
    const startAt = '2026-11-10T11:00:00';
    const shown = await preview(selection, { startAt });
    expect(shown.items.map((line) => line.staffId)).toEqual(['x']);
    expect(shown.serviceTotal.toFixed(2)).toBe('70.00');
    const booking = await save(create, startAt, shown);
    expect(
      booking.items.map((item) => [item.staffId, item.chargedPrice.toFixed(2)]),
    ).toEqual([['x', '70.00']]);
  });

  it('without a start, prices with the rule among all qualified staff', async () => {
    const { selection } = anyStaff();
    const shown = await preview(selection, {});
    expect(shown.items.map((line) => [line.staffId, line.staffSource])).toEqual(
      [['y', BookingLineStaffSource.ESTIMATED]],
    );
    expect(shown.serviceTotal.toFixed(2)).toBe('52.00');
  });

  it('marks a chosen staff member as requested', async () => {
    const { selection } = anyStaff();
    const shown = await preview(selection, {
      startAt: '2026-11-10T10:00:00',
      staffId: 'x',
    });
    expect(shown.items.map((line) => [line.staffId, line.staffSource])).toEqual(
      [['x', BookingLineStaffSource.REQUESTED]],
    );
    expect(shown.serviceTotal.toFixed(2)).toBe('70.00');
  });

  it('keeps the staff member the preview showed while they are free', async () => {
    const { create } = anyStaff();
    // The dialog showed x at 70 (say, y was busy then); y is free again, x is kept.
    const booking = await create.createManual(
      'location',
      {
        serviceIds: ['a'],
        startAt: '2026-11-10T10:00:00',
        anonymous: true,
        firstName: '',
        phone: '',
        preferredStaffIds: ['x'],
        expectedTotal: '70.00',
      },
      actor,
    );
    expect(booking.items.map((item) => item.staffId)).toEqual(['x']);
  });

  it('refuses another price when the shown staff member was taken before saving', async () => {
    const { selection, create, blockingEvents, db } = anyStaff();
    const startAt = '2026-11-10T10:00:00';
    const shown = await preview(selection, { startAt });
    expect(shown.items.map((line) => line.staffId)).toEqual(['y']);
    // y gets busy between the preview and the save: the rule gives x at 70.
    blockingEvents.push({
      ...blockingEvents[0],
      id: 'block-y-morning',
      startDateTime: new Date('2026-11-10T09:00:00Z'),
      endDateTime: new Date('2026-11-10T11:00:00Z'),
    });
    await expect(save(create, startAt, shown)).rejects.toMatchObject({
      errorCode: 'PRICE_CHANGED',
      status: 409,
      payload: {
        expectedTotal: '52.00',
        total: '70.00',
        items: [expect.objectContaining({ staffId: 'x', price: '70.00' })],
      },
    });
    expect(db.booking.create).not.toHaveBeenCalled();
  });

  it('refuses another staff member at the same price: BOOKING_STAFF_CHANGED with the recounted team', async () => {
    const { selection, create, blockingEvents, db, staff } = anyStaff();
    // x and y both ask 52: the rule takes x (same price and load, then id).
    staff.listPricingProfiles.mockResolvedValue(
      ['x', 'y'].map((id) => ({
        id,
        name: id.toUpperCase(),
        priceLevelId: null,
        servicePrices: [{ serviceId: 'a', price: new Prisma.Decimal(52) }],
      })),
    );
    const startAt = '2026-11-10T10:00:00';
    const shown = await preview(selection, { startAt });
    expect(shown.items.map((line) => line.staffId)).toEqual(['x']);
    blockingEvents.push({
      ...blockingEvents[0],
      id: 'block-x-morning',
      staffId: 'x',
      startDateTime: new Date('2026-11-10T09:00:00Z'),
      endDateTime: new Date('2026-11-10T11:00:00Z'),
    });
    await expect(save(create, startAt, shown)).rejects.toMatchObject({
      errorCode: 'BOOKING_STAFF_CHANGED',
      status: 409,
      payload: {
        expectedTotal: '52.00',
        total: '52.00',
        items: [
          expect.objectContaining({
            staffId: 'y',
            staffName: 'Y',
            price: '52.00',
          }),
        ],
      },
    });
    expect(db.booking.create).not.toHaveBeenCalled();
  });

  it('refuses a guest of the bot another staff member than the card showed; the page books whoever is free', async () => {
    const { selection, create, blockingEvents, db, staff, clients } =
      anyStaff();
    staff.listPricingProfiles.mockResolvedValue(
      ['x', 'y'].map((id) => ({
        id,
        name: id.toUpperCase(),
        priceLevelId: null,
        servicePrices: [{ serviceId: 'a', price: new Prisma.Decimal(52) }],
      })),
    );
    clients.resolveForBooking.mockResolvedValue({
      id: 'client',
      firstName: 'Анна',
      lastName: '',
      bannedAt: null,
    });
    const startAt = '2026-11-10T10:00:00';
    const shown = await preview(selection, { startAt });
    expect(shown.items.map((line) => line.staffId)).toEqual(['x']);
    blockingEvents.push({
      ...blockingEvents[0],
      id: 'block-x-morning',
      staffId: 'x',
      startDateTime: new Date('2026-11-10T09:00:00Z'),
      endDateTime: new Date('2026-11-10T11:00:00Z'),
    });
    const admitVisit = vi.fn();
    const book = (context: PublicBookingRequestContext) =>
      create.createPublic(
        'location',
        {
          serviceIds: ['a'],
          startAt,
          firstName: 'Анна',
          phone: '+375291234567',
          preferredStaffIds: ['x'],
          expectedTotal: '52.00',
          idempotencyKey: '00000000-0000-4000-8000-000000000001',
        },
        {
          channel: BookingChannel.PUBLIC_PAGE,
          bookingPageId: null,
          bookingWidgetId: null,
        },
        { source: TrafficSource.DIRECT, detail: null, touch: null },
        context,
      );
    await expect(
      book({
        ip: 'bot',
        trusted: { phone: '375291234567', clientId: null, admitVisit },
      }),
    ).rejects.toMatchObject({
      errorCode: 'BOOKING_STAFF_CHANGED',
      status: 409,
    });
    expect(admitVisit).not.toHaveBeenCalled();
    expect(db.booking.create).not.toHaveBeenCalled();

    const booking = await book({ ip: 'page' });
    expect(booking.items.map((item) => item.staffId)).toEqual(['y']);
  });
});
