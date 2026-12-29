import {
  CalendarEvent,
  CalendarEventRepeatType,
  CalendarEventType,
} from '@prisma/client';
import { testDb } from '../../../../shared/database/transactions/testing/test-database.js';
import { AuditActorRole } from '../../../audit/enums/audit-actor-role.enum.js';
import { CalendarEventService } from './calendar-event.service.js';

describe('Calendar block audit', () => {
  const actor = { id: 'owner', name: 'Owner', role: AuditActorRole.OWNER };
  const block: CalendarEvent = {
    id: 'block',
    locationId: 'location',
    staffId: null,
    title: 'Closed',
    reason: null,
    notes: null,
    type: CalendarEventType.BLOCK,
    repeatType: CalendarEventRepeatType.WEEKLY,
    startDateTime: new Date('2026-11-04T09:00:00Z'),
    endDateTime: new Date('2026-11-04T10:00:00Z'),
    daysMask: '1111100',
    repeatUntil: null,
    createdByUserId: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  };
  const calendarEvent = {
    findFirst: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
    create: vi.fn(),
  };
  const calendarEventCancelledOccurrence = {
    upsert: vi.fn(),
    createMany: vi.fn(),
  };
  const tx = { calendarEvent, calendarEventCancelledOccurrence };
  const db = {
    $transaction: vi.fn(),
    calendarEvent,
    calendarEventCancelledOccurrence,
  };
  const events = { publish: vi.fn() };
  const locations = { getLocale: vi.fn() };
  const service = new CalendarEventService(
    testDb(db),
    events as never,
    locations as never,
  );
  // The API takes the location wall time: 12:00 in Minsk is the stored 09:00 UTC.
  const wallStart = '2026-11-04T12:00:00';
  const wallEnd = '2026-11-04T13:00:00';
  beforeEach(() => {
    vi.resetAllMocks();
    locations.getLocale.mockResolvedValue({ timezone: 'Europe/Minsk' });
    db.calendarEvent.findFirst.mockResolvedValue(block);
    db.$transaction.mockImplementation((operation) =>
      typeof operation === 'function' ? operation(tx) : Promise.all(operation),
    );
    db.calendarEvent.create.mockResolvedValue(block);
    tx.calendarEventCancelledOccurrence.createMany.mockResolvedValue({
      count: 1,
    });
  });

  it('records a location-wide block with no staff assignment', async () => {
    await service.create(
      'location',
      {
        repeatType: CalendarEventRepeatType.WEEKLY,
        startDateTime: wallStart,
        endDateTime: wallEnd,
      },
      actor,
    );
    expect(events.publish).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'calendar-block.created' }),
      expect.objectContaining({
        locationId: 'location',
        actor,
        audit: expect.objectContaining({
          entityType: 'CALENDAR',
          entityId: 'block',
          eventType: 'CALENDAR_BLOCK_CREATED',
        }),
      }),
    );
  });

  it('saves the wall time of the location as instants', async () => {
    await service.create(
      'location',
      {
        repeatType: CalendarEventRepeatType.WEEKLY,
        startDateTime: wallStart,
        endDateTime: wallEnd,
      },
      actor,
    );
    expect(tx.calendarEvent.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        startDateTime: new Date('2026-11-04T09:00:00Z'),
        endDateTime: new Date('2026-11-04T10:00:00Z'),
      }),
    });
  });

  it('keeps staff-specific block events in the staff history', async () => {
    db.calendarEvent.create.mockResolvedValue({ ...block, staffId: 'staff' });
    await service.create(
      'location',
      {
        staffIds: ['staff'],
        repeatType: CalendarEventRepeatType.WEEKLY,
        startDateTime: wallStart,
        endDateTime: wallEnd,
      },
      actor,
    );
    expect(events.publish).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'calendar-block.created' }),
      expect.objectContaining({
        audit: expect.objectContaining({
          entityType: 'STAFF',
          entityId: 'staff',
          eventType: 'CALENDAR_BLOCK_CREATED',
        }),
      }),
    );
  });

  it('records a detached occurrence with its original occurrence date and changed times', async () => {
    tx.calendarEvent.create.mockResolvedValue({
      ...block,
      id: 'exception',
      repeatType: CalendarEventRepeatType.NONE,
      startDateTime: new Date('2026-11-11T11:00:00Z'),
    });
    await service.moveOccurrence(
      'location',
      'block',
      {
        thisOnly: true,
        occurrenceDate: '2026-11-11',
        startDateTime: '2026-11-11T14:00:00',
        endDateTime: '2026-11-11T15:00:00',
      },
      actor,
    );
    expect(events.publish).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'calendar-block.moved' }),
      expect.objectContaining({
        audit: expect.objectContaining({
          eventType: 'CALENDAR_BLOCK_MOVED',
          payload: expect.objectContaining({
            occurrenceDate: '2026-11-11',
            changes: expect.arrayContaining([
              expect.objectContaining({
                field: 'startDateTime',
                to: '2026-11-11T11:00:00.000Z',
              }),
            ]),
          }),
        }),
      }),
    );
  });

  it.each([true, false])(
    'records deletion with thisOnly=%s',
    async (thisOnly) => {
      await service.delete(
        'location',
        'block',
        { thisOnly, occurrenceDate: thisOnly ? '2026-11-11' : undefined },
        actor,
      );
      expect(events.publish).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'calendar-block.deleted' }),
        expect.objectContaining({
          audit: expect.objectContaining({
            eventType: 'CALENDAR_BLOCK_DELETED',
            actionType: 'DELETE',
            payload: expect.objectContaining({
              occurrenceDate: thisOnly ? '2026-11-11' : undefined,
            }),
          }),
        }),
      );
    },
  );

  it('does not record an occurrence change when its transaction fails', async () => {
    tx.calendarEvent.create.mockRejectedValue(new Error('Insert failed'));
    await expect(
      service.update(
        'location',
        'block',
        {
          thisOnly: true,
          occurrenceDate: '2026-11-11',
          repeatType: CalendarEventRepeatType.WEEKLY,
          startDateTime: wallStart,
          endDateTime: wallEnd,
        },
        actor,
      ),
    ).rejects.toThrow('Insert failed');
    expect(events.publish).not.toHaveBeenCalled();
  });

  it('does not report an already cancelled occurrence as a new deletion', async () => {
    tx.calendarEventCancelledOccurrence.createMany.mockResolvedValue({
      count: 0,
    });
    await service.delete(
      'location',
      'block',
      { thisOnly: true, occurrenceDate: '2026-11-11' },
      actor,
    );
    expect(events.publish).not.toHaveBeenCalled();
  });

  it('keeps who closed the time', async () => {
    await service.create(
      'location',
      {
        staffIds: ['staff'],
        repeatType: CalendarEventRepeatType.NONE,
        startDateTime: wallStart,
        endDateTime: wallEnd,
      },
      actor,
    );
    expect(tx.calendarEvent.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ createdByUserId: 'owner' }),
    });
  });

  it.each(['update', 'moveOccurrence'] as const)(
    'a repeat split off by %s keeps the author of the series',
    async (method) => {
      db.calendarEvent.findFirst.mockResolvedValue({
        ...block,
        createdByUserId: 'master',
      });
      await service[method](
        'location',
        'block',
        {
          thisOnly: true,
          occurrenceDate: '2026-11-11',
          repeatType: CalendarEventRepeatType.WEEKLY,
          startDateTime: wallStart,
          endDateTime: wallEnd,
        },
        actor,
      );
      expect(tx.calendarEvent.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ createdByUserId: 'master' }),
      });
    },
  );

  it('a deleted repeat carries its own instants', async () => {
    await service.delete(
      'location',
      'block',
      { thisOnly: true, occurrenceDate: '2026-11-11' },
      actor,
    );
    expect(events.publish).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        data: expect.objectContaining({
          startAt: '2026-11-11T09:00:00.000Z',
          endAt: '2026-11-11T10:00:00.000Z',
          repeating: false,
        }),
      }),
    );
  });

  it('records reassignment in both affected staff histories', async () => {
    db.calendarEvent.findFirst.mockResolvedValue({
      ...block,
      staffId: 'previous-staff',
    });
    db.calendarEvent.update.mockResolvedValue({
      ...block,
      staffId: 'next-staff',
    });
    await service.update(
      'location',
      'block',
      {
        thisOnly: false,
        staffId: 'next-staff',
        repeatType: CalendarEventRepeatType.WEEKLY,
        startDateTime: wallStart,
        endDateTime: wallEnd,
      },
      actor,
    );
    expect(events.publish).toHaveBeenCalledTimes(2);
    expect(events.publish).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'calendar-block.updated' }),
      expect.objectContaining({
        audit: expect.objectContaining({
          entityId: 'previous-staff',
          eventType: 'CALENDAR_BLOCK_UPDATED',
        }),
      }),
    );
    expect(events.publish).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'calendar-block.updated' }),
      expect.objectContaining({
        audit: expect.objectContaining({
          entityId: 'next-staff',
          eventType: 'CALENDAR_BLOCK_UPDATED',
        }),
      }),
    );
  });
});
