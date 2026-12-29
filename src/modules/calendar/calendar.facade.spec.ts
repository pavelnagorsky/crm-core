import { AuditActorRole } from '../audit/enums/audit-actor-role.enum.js';
const actor = {
  id: 'owner',
  name: 'Owner',
  role: AuditActorRole.OWNER,
} as const;
import { NotFoundException } from '@nestjs/common';
import { DomainEventPublisher } from '../domain-events/services/domain-event-publisher.service.js';
import { Test } from '@nestjs/testing';
import {
  BookingStatus,
  BookingVisibility,
  CalendarEvent,
  CalendarEventRepeatType,
  CalendarEventType,
  StaffKind,
} from '@prisma/client';
import { testDb } from '../../shared/database/transactions/testing/test-database.js';
import { DatabaseService } from '../../database/database.service.js';
import { TimeUtils } from '../../shared/time/time.utils.js';
import { ErrorCode } from '../../shared/validation/error-codes.enum.js';
import { LocationService } from '../location/services/location.service.js';
import { ServiceCatalogFacade } from '../services/catalog/service-catalog.facade.js';
import { StaffScheduleService } from '../staff/services/staff-schedule.service.js';
import { StaffService } from '../staff/services/staff.service.js';
import { CalendarCalculator } from './calculators/calendar.calculator.js';
import { CalendarFacade } from './calendar.facade.js';
import { GetCalendarRequestDto } from './dto/get-calendar-request.dto.js';
import { UpdateCalendarEventDto } from './dto/update-calendar-event.dto.js';
import { BookingOccupancyService } from '../bookings/services/read/booking-occupancy.service.js';
import { SlotEngine } from './calculators/slot-engine.js';
import { CalendarItemType } from './enums/calendar-item-type.enum.js';
import { GroupSessionOccupancyService } from '../group-sessions/services/read/group-session-occupancy.service.js';
import { AvailabilityLoader } from './services/availability/availability-loader.service.js';
import { CalendarAvailabilityService } from './services/availability/calendar-availability.service.js';
import { SlotSelectionService } from './services/availability/slot-selection.service.js';
import { CalendarEventService } from './services/events/calendar-event.service.js';
import { CalendarViewBuilderService } from './services/view/calendar-view-builder.service.js';
import { WorkingTimeService } from './services/availability/working-time.service.js';
import { BlockIntervalService } from './services/events/block-interval.service.js';

function seriesEvent(): CalendarEvent {
  return {
    id: 'event-1',
    locationId: 'biz',
    staffId: 'staff-1',
    type: CalendarEventType.BLOCK,
    reason: null,
    title: 'Обед',
    notes: null,
    repeatType: CalendarEventRepeatType.WEEKLY,
    startDateTime: new Date('2026-10-01T09:00:00.000Z'),
    endDateTime: new Date('2026-10-01T10:00:00.000Z'),
    daysMask: '1111100',
    repeatUntil: new Date('2026-12-31'),
    createdByUserId: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  };
}

function singleOccurrenceUpdate(): UpdateCalendarEventDto {
  return {
    thisOnly: true,
    title: 'Обед',
    startDateTime: '2026-10-08T11:00:00',
    endDateTime: '2026-10-08T12:00:00',
    repeatType: CalendarEventRepeatType.WEEKLY,
    daysMask: '1111100',
    repeatUntil: '2026-12-31',
    occurrenceDate: '2026-10-08',
  };
}

describe('CalendarFacade.update', () => {
  const tx = {
    calendarEventCancelledOccurrence: { upsert: vi.fn() },
    calendarEvent: { create: vi.fn(), update: vi.fn() },
  };
  const db = {
    calendarEvent: {
      findFirst: vi.fn(),
      update: tx.calendarEvent.update,
    },
    $transaction: vi.fn(
      async (fn: (client: typeof tx) => Promise<CalendarEvent>) => fn(tx),
    ),
  };

  let service: CalendarFacade;

  beforeEach(async () => {
    vi.clearAllMocks();
    db.$transaction.mockImplementation(
      async (fn: (client: typeof tx) => Promise<CalendarEvent>) => fn(tx),
    );
    const module = await Test.createTestingModule({
      providers: [
        CalendarFacade,
        CalendarEventService,
        CalendarAvailabilityService,
        SlotSelectionService,
        AvailabilityLoader,
        {
          provide: GroupSessionOccupancyService,
          useValue: { listHeld: vi.fn().mockResolvedValue([]) },
        },
        SlotEngine,
        {
          provide: BookingOccupancyService,
          useValue: { listBooked: vi.fn().mockResolvedValue([]) },
        },
        CalendarViewBuilderService,
        { provide: WorkingTimeService, useValue: { list: vi.fn() } },
        { provide: BlockIntervalService, useValue: {} },
        { provide: DatabaseService, useValue: testDb(db) },
        { provide: StaffService, useValue: {} },
        { provide: StaffScheduleService, useValue: {} },
        {
          provide: LocationService,
          useValue: { getLocale: async () => ({ timezone: 'UTC' }) },
        },
        { provide: ServiceCatalogFacade, useValue: {} },
        { provide: CalendarCalculator, useValue: {} },
        { provide: DomainEventPublisher, useValue: { publish: vi.fn() } },
      ],
    }).compile();
    service = module.get(CalendarFacade);
  });

  it('detaches one occurrence as a non-repeating event', async () => {
    db.calendarEvent.findFirst.mockResolvedValue(seriesEvent());
    tx.calendarEvent.create.mockResolvedValue({
      ...seriesEvent(),
      id: 'exception-1',
    });

    await service.update('biz', 'event-1', singleOccurrenceUpdate(), actor);

    expect(db.calendarEvent.findFirst).toHaveBeenCalledWith({
      where: {
        location: { deletedAt: null, brand: { deletedAt: null } },
        id: 'event-1',
        locationId: 'biz',
      },
    });
    expect(tx.calendarEventCancelledOccurrence.upsert).toHaveBeenCalledWith({
      where: {
        eventId_occurrenceDate: {
          eventId: 'event-1',
          occurrenceDate: new Date('2026-10-08'),
        },
      },
      create: { eventId: 'event-1', occurrenceDate: new Date('2026-10-08') },
      update: {},
    });
    expect(tx.calendarEvent.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        locationId: 'biz',
        staffId: 'staff-1',
        startDateTime: new Date('2026-10-08T11:00:00Z'),
        endDateTime: new Date('2026-10-08T12:00:00Z'),
        repeatType: CalendarEventRepeatType.NONE,
        daysMask: null,
        repeatUntil: null,
      }),
    });
    expect(db.calendarEvent.update).not.toHaveBeenCalled();
  });

  it('returns 404 when the block belongs to another business', async () => {
    db.calendarEvent.findFirst.mockResolvedValue(null);

    await expect(
      service.update('other', 'event-1', singleOccurrenceUpdate(), actor),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe('CalendarFacade.moveOccurrence', () => {
  const tx = {
    calendarEventCancelledOccurrence: { upsert: vi.fn() },
    calendarEvent: { create: vi.fn(), update: vi.fn() },
  };
  const db = {
    calendarEvent: {
      findFirst: vi.fn(),
      update: tx.calendarEvent.update,
    },
    $transaction: vi.fn(
      async (fn: (client: typeof tx) => Promise<CalendarEvent>) => fn(tx),
    ),
  };

  let service: CalendarFacade;

  beforeEach(async () => {
    vi.clearAllMocks();
    db.$transaction.mockImplementation(
      async (fn: (client: typeof tx) => Promise<CalendarEvent>) => fn(tx),
    );
    const module = await Test.createTestingModule({
      providers: [
        CalendarFacade,
        CalendarEventService,
        CalendarAvailabilityService,
        SlotSelectionService,
        AvailabilityLoader,
        {
          provide: GroupSessionOccupancyService,
          useValue: { listHeld: vi.fn().mockResolvedValue([]) },
        },
        SlotEngine,
        {
          provide: BookingOccupancyService,
          useValue: { listBooked: vi.fn().mockResolvedValue([]) },
        },
        CalendarViewBuilderService,
        { provide: WorkingTimeService, useValue: { list: vi.fn() } },
        { provide: BlockIntervalService, useValue: {} },
        { provide: DatabaseService, useValue: testDb(db) },
        { provide: StaffService, useValue: {} },
        { provide: StaffScheduleService, useValue: {} },
        {
          provide: LocationService,
          useValue: { getLocale: async () => ({ timezone: 'UTC' }) },
        },
        { provide: ServiceCatalogFacade, useValue: {} },
        { provide: CalendarCalculator, useValue: {} },
        { provide: DomainEventPublisher, useValue: { publish: vi.fn() } },
      ],
    }).compile();
    service = module.get(CalendarFacade);
  });

  it('shifts the whole series without touching the other fields', async () => {
    db.calendarEvent.findFirst.mockResolvedValue(seriesEvent());
    db.calendarEvent.update.mockResolvedValue({
      ...seriesEvent(),
      id: 'event-1',
    });

    await service.moveOccurrence(
      'biz',
      'event-1',
      {
        thisOnly: false,
        startDateTime: '2026-10-02T11:00:00',
        endDateTime: '2026-10-02T12:00:00',
      },
      actor,
    );

    expect(db.calendarEvent.update).toHaveBeenCalledWith({
      where: { id: 'event-1' },
      data: {
        startDateTime: new Date('2026-10-02T11:00:00Z'),
        endDateTime: new Date('2026-10-02T12:00:00Z'),
      },
    });
    expect(db.$transaction).toHaveBeenCalledOnce();
  });

  it('detaches one occurrence and keeps the stored title, reason, and notes', async () => {
    db.calendarEvent.findFirst.mockResolvedValue({
      ...seriesEvent(),
      reason: 'перерыв',
      notes: 'кухня',
    });
    tx.calendarEvent.create.mockResolvedValue({
      ...seriesEvent(),
      id: 'exception-1',
    });

    await service.moveOccurrence(
      'biz',
      'event-1',
      {
        thisOnly: true,
        occurrenceDate: '2026-10-08',
        startDateTime: '2026-10-08T11:00:00',
        endDateTime: '2026-10-08T12:00:00',
      },
      actor,
    );

    expect(tx.calendarEventCancelledOccurrence.upsert).toHaveBeenCalledWith({
      where: {
        eventId_occurrenceDate: {
          eventId: 'event-1',
          occurrenceDate: new Date('2026-10-08'),
        },
      },
      create: { eventId: 'event-1', occurrenceDate: new Date('2026-10-08') },
      update: {},
    });
    expect(tx.calendarEvent.create).toHaveBeenCalledWith({
      data: {
        locationId: 'biz',
        staffId: 'staff-1',
        type: CalendarEventType.BLOCK,
        reason: 'перерыв',
        title: 'Обед',
        notes: 'кухня',
        repeatType: CalendarEventRepeatType.NONE,
        startDateTime: new Date('2026-10-08T11:00:00Z'),
        endDateTime: new Date('2026-10-08T12:00:00Z'),
        daysMask: null,
        repeatUntil: null,
        createdByUserId: null,
      },
    });
    expect(db.calendarEvent.update).not.toHaveBeenCalled();
  });

  it('returns 404 when the series belongs to another business', async () => {
    db.calendarEvent.findFirst.mockResolvedValue(null);

    await expect(
      service.moveOccurrence(
        'other',
        'event-1',
        {
          thisOnly: false,
          startDateTime: '2026-10-02T11:00:00',
          endDateTime: '2026-10-02T12:00:00',
        },
        actor,
      ),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe('CalendarFacade.getManualAvailableSlots', () => {
  const db = {
    location: { findUnique: vi.fn() },
    service: { findMany: vi.fn() },
    calendarEvent: { findMany: vi.fn() },
  };
  const staff = {
    listActiveWithServices: vi
      .fn()
      .mockResolvedValue([
        { id: 'staff-1', staffServices: [{ serviceId: 'service-1' }] },
      ]),
  };
  const schedule = { effectiveShifts: vi.fn() };
  const location = {
    getBookingSettings: vi.fn(() => db.location.findUnique()),
  };
  const services = {
    resolveServicesForAvailability: vi.fn(() => db.service.findMany()),
  };

  let service: CalendarFacade;

  const business = {
    timezone: 'UTC',
    advanceBookingWindowDays: 15,
    slotIntervalMinutes: 30,
    minimumBookingNoticeMinutes: 120,
    bookingVisibility: BookingVisibility.PRIVATE,
  };

  beforeEach(async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-09-28T10:00:00.000Z'));
    vi.clearAllMocks();
    db.location.findUnique.mockResolvedValue(business);
    db.service.findMany.mockResolvedValue([
      { id: 'service-1', durationMinutes: 30, bufferMinutes: 0 },
    ]);
    schedule.effectiveShifts.mockResolvedValue([
      {
        staffId: 'staff-1',
        date: '2026-09-28',
        startMinute: 540,
        endMinute: 570,
      },
    ]);
    db.calendarEvent.findMany.mockResolvedValue([]);

    const module = await Test.createTestingModule({
      providers: [
        CalendarFacade,
        CalendarEventService,
        CalendarAvailabilityService,
        SlotSelectionService,
        AvailabilityLoader,
        {
          provide: GroupSessionOccupancyService,
          useValue: { listHeld: vi.fn().mockResolvedValue([]) },
        },
        SlotEngine,
        {
          provide: BookingOccupancyService,
          useValue: { listBooked: vi.fn().mockResolvedValue([]) },
        },
        CalendarViewBuilderService,
        { provide: WorkingTimeService, useValue: { list: vi.fn() } },
        { provide: BlockIntervalService, useValue: {} },
        { provide: DatabaseService, useValue: testDb(db) },
        { provide: StaffService, useValue: staff },
        { provide: StaffScheduleService, useValue: schedule },
        { provide: LocationService, useValue: location },
        { provide: ServiceCatalogFacade, useValue: services },
        CalendarCalculator,
        { provide: DomainEventPublisher, useValue: { publish: vi.fn() } },
      ],
    }).compile();
    service = module.get(CalendarFacade);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('returns slots when online booking is closed, including earlier today', async () => {
    const days = await service.getManualAvailableSlots('biz', {
      serviceId: 'service-1',
      from: '2026-09-01',
      to: '2026-09-30',
    });

    expect(days).toEqual([{ date: '2026-09-28', slots: [{ time: '09:00' }] }]);
    expect(schedule.effectiveShifts).toHaveBeenCalledWith(
      'biz',
      '2026-09-28',
      '2026-09-30',
      { staffIds: ['staff-1'], tx: undefined, cached: true },
    );
  });

  it('returns an empty list when every requested day is before today', async () => {
    const days = await service.getManualAvailableSlots('biz', {
      serviceId: 'service-1',
      from: '2026-09-01',
      to: '2026-09-27',
    });

    expect(days).toEqual([]);
    expect(schedule.effectiveShifts).not.toHaveBeenCalled();
  });

  it('rejects a range longer than 62 days', async () => {
    await expect(
      service.getManualAvailableSlots('biz', {
        serviceId: 'service-1',
        from: '2026-09-01',
        to: '2026-11-02',
      }),
    ).rejects.toMatchObject({
      errorCode: ErrorCode.BOOKING_SLOT_RANGE_TOO_LONG.code,
    });
    expect(db.location.findUnique).not.toHaveBeenCalled();
  });
});

describe('CalendarFacade.getCalendar', () => {
  const db = {
    calendarEvent: { findMany: vi.fn() },
  };
  const business = { getLocale: vi.fn() };
  const bookings = { listForCalendar: vi.fn() };
  const staff = {
    namesByIds: vi.fn(),
    listActiveWithServices: vi.fn(),
  };
  const schedule = { effectiveShifts: vi.fn() };

  let service: CalendarFacade;

  function oneTime(
    id: string,
    start: string,
    end: string,
    overrides: Partial<CalendarEvent> = {},
  ): CalendarEvent {
    return {
      id,
      locationId: 'biz',
      staffId: null,
      type: CalendarEventType.BLOCK,
      reason: null,
      title: null,
      notes: null,
      repeatType: CalendarEventRepeatType.NONE,
      startDateTime: new Date(start),
      endDateTime: new Date(end),
      daysMask: null,
      repeatUntil: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      cancelledOccurrences: [],
      ...overrides,
    } as CalendarEvent & { cancelledOccurrences: { occurrenceDate: Date }[] };
  }

  async function getCalendar(dto: GetCalendarRequestDto) {
    const timezone = 'Europe/Moscow';
    const feed = await bookings.listForCalendar(
      'biz',
      TimeUtils.localToUtc(`${dto.from}T00:00:00`, timezone),
      TimeUtils.localToUtc(
        `${TimeUtils.addDaysStr(dto.to, 1)}T00:00:00`,
        timezone,
      ),
      dto.staffIds,
    );
    return service.getCalendar('biz', dto, feed);
  }

  beforeEach(async () => {
    vi.clearAllMocks();
    schedule.effectiveShifts.mockResolvedValue([]);
    business.getLocale.mockResolvedValue({
      timezone: 'Europe/Moscow',
      currency: 'RUB',
    });
    bookings.listForCalendar.mockResolvedValue({ bookings: [], sessions: [] });
    staff.namesByIds.mockResolvedValue(new Map());
    staff.listActiveWithServices.mockResolvedValue([]);
    const module = await Test.createTestingModule({
      providers: [
        CalendarFacade,
        CalendarEventService,
        CalendarAvailabilityService,
        SlotSelectionService,
        AvailabilityLoader,
        {
          provide: GroupSessionOccupancyService,
          useValue: { listHeld: vi.fn().mockResolvedValue([]) },
        },
        SlotEngine,
        {
          provide: BookingOccupancyService,
          useValue: { listBooked: vi.fn().mockResolvedValue([]) },
        },
        CalendarViewBuilderService,
        { provide: WorkingTimeService, useValue: { list: vi.fn() } },
        { provide: BlockIntervalService, useValue: {} },
        CalendarCalculator,
        { provide: DatabaseService, useValue: testDb(db) },
        { provide: StaffService, useValue: staff },
        { provide: StaffScheduleService, useValue: schedule },
        { provide: LocationService, useValue: business },
        { provide: ServiceCatalogFacade, useValue: {} },
        { provide: DomainEventPublisher, useValue: { publish: vi.fn() } },
      ],
    }).compile();
    service = module.get(CalendarFacade);
  });

  it('keeps blocks whose interval overlaps the business-local range', async () => {
    db.calendarEvent.findMany.mockResolvedValue([
      oneTime(
        'in-week',
        '2026-09-22T07:00:00.000Z',
        '2026-09-22T08:00:00.000Z',
      ),
      oneTime(
        'local-boundary',
        '2026-09-20T21:30:00.000Z',
        '2026-09-20T22:00:00.000Z',
      ),
      oneTime('spill', '2026-09-20T20:00:00.000Z', '2026-09-20T21:30:00.000Z', {
        title: '  ',
        reason: ' Обед ',
      }),
      oneTime(
        'outside',
        '2026-10-02T07:00:00.000Z',
        '2026-10-02T08:00:00.000Z',
      ),
    ]);

    const result = await getCalendar({
      from: '2026-09-21',
      to: '2026-09-27',
    });

    expect(result.events.map((event) => event.id)).toEqual([
      'in-week:2026-09-22',
      'local-boundary:2026-09-21',
      'spill:2026-09-20',
    ]);
    expect(result.events.map((event) => event.date)).toEqual([
      '2026-09-22',
      '2026-09-21',
      '2026-09-20',
    ]);
    expect(result.events[0]).toMatchObject({
      entityId: 'in-week',
      type: CalendarEventType.BLOCK,
      title: null,
      subtitle: null,
      price: null,
      editable: true,
      repeating: false,
      staffId: null,
      staffName: null,
    });
    expect(result.events[2]).toMatchObject({
      title: 'Обед',
      startTime: '23:00',
      endTime: '00:30',
    });
    expect(bookings.listForCalendar).toHaveBeenCalledWith(
      'biz',
      TimeUtils.localToUtc('2026-09-21T00:00:00', 'Europe/Moscow'),
      TimeUtils.localToUtc('2026-09-28T00:00:00', 'Europe/Moscow'),
      undefined,
    );
    expect(db.calendarEvent.findMany).toHaveBeenCalledWith({
      where: {
        location: { deletedAt: null, brand: { deletedAt: null } },
        locationId: 'biz',
        AND: [
          {
            OR: [
              {
                repeatType: CalendarEventRepeatType.NONE,
                startDateTime: { lte: new Date('2026-09-28T23:59:59.999Z') },
                endDateTime: { gte: new Date('2026-09-20T00:00:00.000Z') },
              },
              {
                repeatType: { not: CalendarEventRepeatType.NONE },
                startDateTime: { lte: new Date('2026-09-28T23:59:59.999Z') },
                OR: [
                  { repeatUntil: null },
                  {
                    repeatUntil: { gte: new Date('2026-09-21T00:00:00.000Z') },
                  },
                ],
              },
            ],
          },
        ],
      },
      include: { cancelledOccurrences: { select: { occurrenceDate: true } } },
    });
  });

  it('expands a weekly block onto each occurrence and names the staff member', async () => {
    db.calendarEvent.findMany.mockResolvedValue([
      oneTime('week', '2026-09-21T06:00:00.000Z', '2026-09-21T07:00:00.000Z', {
        staffId: 'staff-1',
        title: 'Обед',
        repeatType: CalendarEventRepeatType.WEEKLY,
        daysMask: '1111100',
        cancelledOccurrences: [{ occurrenceDate: new Date('2026-09-22') }],
      } as Partial<CalendarEvent>),
    ]);
    staff.namesByIds.mockResolvedValue(new Map([['staff-1', 'Анна']]));

    const result = await getCalendar({
      from: '2026-09-21',
      to: '2026-09-27',
    });

    expect(result.events.map((event) => event.date)).toEqual([
      '2026-09-21',
      '2026-09-23',
      '2026-09-24',
      '2026-09-25',
    ]);
    expect(result.events[0]).toMatchObject({
      id: 'week:2026-09-21',
      entityId: 'week',
      staffId: 'staff-1',
      staffName: 'Анна',
      title: 'Обед',
      repeating: true,
      editable: true,
      startTime: '09:00',
      endTime: '10:00',
    });
  });

  it('shows a booking from its items next to the blocks', async () => {
    db.calendarEvent.findMany.mockResolvedValue([
      oneTime('lunch', '2026-09-22T09:00:00.000Z', '2026-09-22T10:00:00.000Z', {
        title: 'Обед',
      }),
    ]);
    bookings.listForCalendar.mockResolvedValue({
      sessions: [],
      bookings: [
        {
          id: 'booking-1',
          entityId: 'booking-1',
          status: BookingStatus.CONFIRMED,
          staffId: 'staff-1',
          staffName: 'Анна',
          clientName: 'Мария Иванова',
          serviceLines: ['Стрижка'],
          price: '1500.50',
          startAt: new Date('2026-09-22T07:00:00.000Z'),
          endAt: new Date('2026-09-22T08:00:00.000Z'),
        },
      ],
    });

    const result = await getCalendar({
      from: '2026-09-21',
      to: '2026-09-27',
      staffIds: ['staff-1'],
    });

    expect(result.events).toEqual([
      expect.objectContaining({
        id: 'lunch:2026-09-22',
        type: CalendarEventType.BLOCK,
      }),
      {
        id: 'booking-1',
        type: CalendarItemType.BOOKING,
        status: BookingStatus.CONFIRMED,
        entityId: 'booking-1',
        staffId: 'staff-1',
        staffName: 'Анна',
        clientName: 'Мария Иванова',
        title: null,
        subtitle: 'Стрижка',
        price: '1500.50',
        date: '2026-09-22',
        startTime: '10:00',
        endTime: '11:00',
        seats: null,
        seatsTaken: null,
        waitlistCount: null,
        seriesId: null,
        createdByMe: false,
        editable: false,
        repeating: false,
      },
    ]);
    expect(bookings.listForCalendar).toHaveBeenCalledWith(
      'biz',
      expect.any(Date),
      expect.any(Date),
      ['staff-1'],
    );
  });

  it('drops a cancelled booking', async () => {
    db.calendarEvent.findMany.mockResolvedValue([]);
    bookings.listForCalendar.mockResolvedValue({ bookings: [], sessions: [] });

    const result = await getCalendar({
      from: '2026-09-21',
      to: '2026-09-27',
    });

    expect(result.events).toEqual([]);
  });

  it('closes the column of a staff member without a shift on an open day', async () => {
    db.calendarEvent.findMany.mockResolvedValue([]);
    schedule.effectiveShifts.mockResolvedValue([
      {
        staffId: 'david',
        date: '2026-11-20',
        startMinute: 600,
        endMinute: 1260,
      },
    ]);
    staff.listActiveWithServices.mockResolvedValue([
      { id: 'artur', kind: StaffKind.RESOURCE, staffServices: [] },
      { id: 'david', kind: StaffKind.PERSON, staffServices: [] },
    ]);

    const all = await getCalendar({ from: '2026-11-20', to: '2026-11-20' });
    expect(all.closedTime).toEqual([]);
    expect(all.staffClosedTime).toEqual([
      {
        staffId: 'artur',
        kind: StaffKind.RESOURCE,
        date: '2026-11-20',
        startTime: '10:00',
        endTime: '21:00',
      },
    ]);

    const david = await getCalendar({
      from: '2026-11-20',
      to: '2026-11-20',
      staffIds: ['david'],
    });
    expect(david.staffClosedTime).toEqual([]);
  });
});
