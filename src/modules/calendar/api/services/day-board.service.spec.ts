import {
  BookingStatus,
  StaffKind,
  StaffStatus,
  UserRole,
} from '@prisma/client';
import { OccupancyCalculator } from '../../../occupancy/calculators/occupancy.calculator.js';
import { OccupancyReadService } from '../../../occupancy/services/occupancy-read.service.js';
import { CalendarItemType } from '../../enums/calendar-item-type.enum.js';
import { CalendarController } from '../controllers/calendar.controller.js';
import { DayBoardService } from './day-board.service.js';

const DAY = '2026-12-05';
/** 15:10 in Minsk. */
const NOW = new Date(`${DAY}T12:10:00Z`);

const at = (hour: number) => hour * 60;

function card(overrides: object) {
  return {
    type: CalendarItemType.BOOKING,
    entityId: 'visit-1',
    staffId: 'olga',
    date: DAY,
    startTime: '10:00',
    endTime: '11:00',
    clientName: 'Анна Козлова',
    subtitle: 'Маникюр',
    status: BookingStatus.CONFIRMED,
    ...overrides,
  };
}

/** What the calendar load of the cabinet says of the same day. */
async function loadWindows(
  occupancy: OccupancyReadService,
  staffId: string | undefined,
) {
  const controller = new CalendarController(
    {} as never,
    {} as never,
    { readStaffId: async () => staffId } as never,
    {} as never,
    occupancy,
  );
  const load = await controller.getLoad('loc', { from: DAY, to: DAY }, {
    sub: 'u',
    role: UserRole.USER,
    permissions: {},
  } as never);
  return new Map(
    load.responseValue!.days[0].staff.map((row) => [
      row.staffId,
      row.freeWindows.map(({ start, end }) => ({ from: start, to: end })),
    ]),
  );
}

function setup(events: object[] = []) {
  const work = new Map([
    ['olga', new Map([[DAY, [{ start: at(9), end: at(18) }]]])],
    ['room', new Map([[DAY, [{ start: at(9), end: at(18) }]]])],
  ]);
  const only = (staffIds?: readonly string[]) =>
    new Map([...work].filter(([id]) => staffIds?.includes(id) ?? true));
  const booked = {
    id: 'i1',
    bookingId: 'b1',
    staffId: 'olga',
    startAt: new Date(`${DAY}T13:00:00Z`),
    endAt: new Date(`${DAY}T14:00:00Z`),
    serviceAmount: '30',
    groupSessionId: null,
  };
  const locations = {
    getLocale: vi.fn(async () => ({ timezone: 'Europe/Minsk' })),
    getBookingSettings: vi.fn(async () => ({ slotIntervalMinutes: 15 })),
  };
  const occupancy = new OccupancyReadService(
    {
      workingIntervals: vi.fn(
        async (_id: string, _from: string, _to: string, ids?: string[]) =>
          only(ids),
      ),
    } as never,
    {
      listLoad: vi.fn(async (_id: string, ids?: string[]) =>
        !ids || ids.includes('olga') ? [booked] : [],
      ),
      sessionSeats: vi.fn(async () => new Map()),
    } as never,
    locations as never,
    new OccupancyCalculator(),
    { groupOnlyStaffIds: vi.fn(async () => new Set()) } as never,
    { listScheduled: vi.fn(async () => []) } as never,
  );
  const view = { getCalendar: vi.fn(async () => ({ events })) };
  const member = (
    id: string,
    name: string,
    kind: StaffKind,
    status = StaffStatus.ACTIVE as StaffStatus,
  ) => ({ id, name, kind, status });
  const staff = {
    listInLocation: vi.fn(async () => [
      member('room', 'Кабинет 1', StaffKind.RESOURCE),
      member('olga', 'Ольга', StaffKind.PERSON),
      member('gone', 'Вера', StaffKind.PERSON, StaffStatus.INACTIVE),
    ]),
  };
  return {
    board: new DayBoardService(
      view as never,
      occupancy,
      staff as never,
      locations as never,
    ),
    occupancy,
    view,
  };
}

describe('DayBoardService', () => {
  it.each([[undefined], ['olga']])(
    'on a round minute the free windows are those of calendar/load (staffId=%s)',
    async (staffId) => {
      vi.useFakeTimers({ toFake: ['Date'], now: NOW });
      try {
        const { board, occupancy } = setup();
        const windows = await loadWindows(occupancy, staffId);
        const { staff } = await board.read('loc', DAY, staffId, NOW);
        expect(staff.length).toBeGreaterThan(0);
        for (const column of staff)
          expect(column.free).toEqual(windows.get(column.id));
        expect(staff.find((column) => column.id === 'olga')!.free).toEqual([
          { from: '15:10', to: '16:00' },
          { from: '17:00', to: '18:00' },
        ]);
      } finally {
        vi.useRealTimers();
      }
    },
  );

  it('today the free time starts on five minutes, the load on the raw one', async () => {
    const now = new Date(`${DAY}T12:12:00Z`);
    vi.useFakeTimers({ toFake: ['Date'], now });
    try {
      const { board, occupancy } = setup();
      const after = { from: '17:00', to: '18:00' };
      const windows = await loadWindows(occupancy, 'olga');
      expect(windows.get('olga')).toEqual([
        { from: '15:12', to: '16:00' },
        after,
      ]);
      const { staff } = await board.read('loc', DAY, 'olga', now);
      expect(staff[0].free).toEqual([{ from: '15:15', to: '16:00' }, after]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a day off tells the next own shift, others see no such line', async () => {
    const { board } = setup();
    const next = { day: DAY, from: '09:00', to: '18:00' };
    const off = await board.read('loc', '2026-12-04', 'olga', NOW);
    expect(off.nextShift).toEqual(next);
    const all = await board.read('loc', '2026-12-04', undefined, NOW);
    expect(all.nextShift).toBeNull();
    const works = await board.read('loc', DAY, 'olga', NOW);
    expect(works.nextShift).toBeNull();
    const last = await board.read('loc', '2026-12-06', 'olga', NOW);
    expect(last.nextShift).toBeNull();
  });

  it('another day is not rounded', async () => {
    const { board } = setup();
    const yesterday = new Date(NOW.getTime() - 24 * 3_600_000 + 2 * 60_000);
    const { staff } = await board.read('loc', DAY, 'olga', yesterday);
    expect(staff[0].free).toEqual([
      { from: '09:00', to: '16:00' },
      { from: '17:00', to: '18:00' },
    ]);
  });

  it('people first, then places; someone who left only with bookings', async () => {
    const ids = async (events: object[]) =>
      (await setup(events).board.read('loc', DAY, undefined, NOW)).staff.map(
        (column) => column.id,
      );
    await expect(ids([])).resolves.toEqual(['olga', 'room']);
    await expect(ids([card({ staffId: 'gone' })])).resolves.toEqual([
      'olga',
      'gone',
      'room',
    ]);
  });

  it('rows by time: a class is one row, a request waits only until its time, blocks are left out', async () => {
    const { board } = setup([
      card({
        startTime: '16:00',
        endTime: '17:00',
        status: BookingStatus.PENDING,
      }),
      card({
        startTime: '15:00',
        endTime: '16:00',
        status: BookingStatus.PENDING,
      }),
      card({}),
      card({
        type: CalendarItemType.GROUP_SESSION,
        startTime: '17:00',
        endTime: '18:00',
        title: 'Йога',
        clientName: null,
        seats: 10,
        seatsTaken: 6,
      }),
      card({
        startTime: '14:00',
        endTime: '14:30',
        status: BookingStatus.NO_SHOW,
      }),
      card({ type: CalendarItemType.BLOCK, startTime: '12:00' }),
    ]);
    const { staff } = await board.read('loc', DAY, 'olga', NOW);
    expect(staff).toHaveLength(1);
    expect(staff[0]).toMatchObject({
      kind: StaffKind.PERSON,
      shift: { from: '09:00', to: '18:00' },
      bookings: [
        {
          visit: 'visit-1',
          time: '10:00',
          title: 'Анна К.',
          note: 'Маникюр',
          waiting: false,
          noShow: false,
          past: true,
        },
        { time: '14:00', noShow: true },
        { time: '15:00', waiting: false, past: false },
        { time: '16:00', waiting: true, past: false },
        { time: '17:00', title: 'Йога', note: '6 из 10 мест', waiting: false },
      ],
    });
  });
});
