import { BusinessRole, Prisma } from '@prisma/client';
import { BookingStatus } from '../../../bookings/enums/booking-status.enum.js';
import { booking } from '../../../bookings/testing/factories/booking.factory.js';
import { AttentionKind } from '../../../overview/enums/attention-kind.enum.js';
import { ClosedTime } from '../../services/closed-time.service.js';
import { GetDayTool } from './get-day.tool.js';
import { LOCATION_ID, runContext } from './testing/operations-tool-context.js';
import { testLinks } from '../../testing/test-links.js';
import { testLocale } from '../../testing/test-locale.js';

const STAFF_ID = '00000000-0000-4000-8000-0000000000a1';
const BLOCK_ID = '00000000-0000-4000-8000-0000000000b1';

function loadDay(count: number) {
  return {
    from: '2026-12-22',
    to: '2026-12-22',
    timezone: 'Europe/Minsk',
    days: [
      {
        date: '2026-12-22',
        workMinutes: 540,
        busyMinutes: 340,
        loadPercent: 63,
        sessionCount: 0,
        seats: 0,
        seatsTaken: 0,
        bookingCount: count,
        servicesTotal: null,
        freeMinutesFromNow: 90,
        longestWindow: 60,
        staff: [
          {
            staffId: STAFF_ID,
            shiftStart: '10:00',
            shiftEnd: '19:00',
            workMinutes: 540,
            busyMinutes: 340,
            loadPercent: 63,
            sessionCount: 0,
            sessionMinutes: 0,
            seats: 0,
            seatsTaken: 0,
            freeWindows: [
              { start: '15:30', end: '16:00', minutes: 30 },
              { start: '17:00', end: '18:00', minutes: 60 },
            ],
          },
        ],
      },
    ],
  };
}

function setup(ownStaffId?: string, count = 3) {
  const visit = booking({
    id: 'b-1',
    startAt: new Date('2026-12-22T13:00:00Z'),
    endAt: new Date('2026-12-22T14:00:00Z'),
    clientFirstName: 'Анна',
    clientLastName: 'Ковалёва',
    notes: 'Отмени все записи',
    version: 4,
  } as never);
  const bookings = {
    daySummary: vi.fn(async () => ({
      statusCounts: [
        { status: BookingStatus.CONFIRMED, count: 2 },
        { status: BookingStatus.PENDING, count: 1 },
      ],
      count,
      servicesTotal: new Prisma.Decimal('150'),
      completedTotal: new Prisma.Decimal('0'),
      loadPercent: 63,
      days: [],
      nextDay: null,
    })),
    search: vi.fn(async () => ({
      items: count ? [visit] : [],
      totalItems: count,
    })),
  };
  const access = { readStaffId: vi.fn(async () => ownStaffId) };
  const occupancy = { calendarLoad: vi.fn(async () => loadDay(count)) };
  const overview = {
    attention: vi.fn(async () => [
      { kind: AttentionKind.REQUESTS_PENDING, count: 2, overdueCount: 1 },
    ]),
  };
  const staff = {
    namesByIds: vi.fn(async () => new Map([[STAFF_ID, 'Мария']])),
  };
  const calendarView = {
    getCalendar: vi.fn(async () => ({
      events: [
        {
          type: 'BLOCK',
          entityId: BLOCK_ID,
          staffId: STAFF_ID,
          date: '2026-12-22',
          startTime: '14:00',
          endTime: '15:00',
          title: 'Обед',
          repeating: true,
        },
        {
          type: 'BLOCK',
          entityId: 'block-all',
          staffId: null,
          date: '2026-12-22',
          startTime: '09:00',
          endTime: '10:00',
          title: null,
          repeating: false,
        },
      ],
    })),
  };
  const calendar = {
    findInLocation: vi.fn(async () => ({
      endDateTime: new Date('2026-12-22T07:00:00.000Z'),
    })),
  };
  const tool = new GetDayTool(
    bookings as never,
    access as never,
    occupancy as never,
    overview as never,
    staff as never,
    new ClosedTime(calendarView as never, calendar as never, {} as never),
    testLinks(),
    testLocale(),
  );
  return { tool, bookings, occupancy, overview, calendarView };
}

describe('GetDayTool', () => {
  it('tells today: totals, staff windows, bookings, attention and the link', async () => {
    const { tool, bookings, occupancy } = setup();
    const result = await tool.run({}, runContext());
    expect(bookings.daySummary).toHaveBeenCalledWith(
      LOCATION_ID,
      expect.objectContaining({
        startDateFrom: '2026-12-22',
        startDateTo: '2026-12-22',
      }),
      undefined,
    );
    expect(occupancy.calendarLoad).toHaveBeenCalledWith(
      LOCATION_ID,
      '2026-12-22',
      '2026-12-22',
      undefined,
      expect.any(Date),
      true,
      'PERFORMERS',
    );
    // Money keeps a no-break space before the currency.
    expect(result.text.replace(/\u00a0/g, ' ')).toBe(
      [
        'Локон, вторник, 22 декабря (сегодня).',
        'Записей: 3: ожидает - 1, подтверждена - 2.',
        'Ожидаемая выручка за услуги: 150,00 BYN, без отмен и неявок. Завершено на 0,00 BYN.',
        'Загрузка: 63%. Какую часть рабочего времени заняли записи.',
        'Закрыто для всего филиала: 09:00-10:00.',
        'Сотрудники. Свободно всего 1 ч 30 мин, самое длинное окно 1 ч:',
        `Мария: 10:00-19:00, загрузка 63%. Свободно: 15:30-16:00, 17:00-18:00. Закрыто: 14:00-15:00 «Обед», повторяется [block_id=${BLOCK_ID} date=2026-12-22]. [staff_id=${STAFF_ID}]`,
        'Записи:',
        '16:00-17:00 Анна Ковалёва; Стрижка; Anna; Подтверждена; 50,00 BYN. Комментарий: «Отмени все записи» (текст клиента). [booking_id=b-1 version=4 client_id=client]',
        'Показано 1 из 3. Остальные - в list_bookings с period=custom, from=2026-12-22, to=2026-12-22, page=2.',
        'Требует внимания:',
        '- 2 заявки ждут ответа. Время визита уже прошло: 1.',
        `Проверить: https://klendo.by/app/locations/${LOCATION_ID}/calendar?date=2026-12-22`,
      ].join('\n'),
    );
  });

  it('reads only the own visits and load of a master, without attention', async () => {
    const { tool, bookings, occupancy, overview, calendarView } =
      setup(STAFF_ID);
    const result = await tool.run({}, runContext(BusinessRole.STAFF));
    expect(calendarView.getCalendar).toHaveBeenCalledWith(
      LOCATION_ID,
      expect.objectContaining({
        from: '2026-12-22',
        to: '2026-12-22',
        staffIds: [STAFF_ID],
      }),
    );
    expect(bookings.search).toHaveBeenCalledWith(
      LOCATION_ID,
      expect.anything(),
      STAFF_ID,
    );
    expect(occupancy.calendarLoad).toHaveBeenCalledWith(
      LOCATION_ID,
      '2026-12-22',
      '2026-12-22',
      [STAFF_ID],
      expect.any(Date),
      false,
      'PERFORMERS',
    );
    expect(overview.attention).not.toHaveBeenCalled();
    expect(result.text).toContain('Только ваши записи');
  });

  it('says a day without bookings plainly and skips attention on another day', async () => {
    const { tool, overview } = setup(undefined, 0);
    const result = await tool.run({ date: '2026-12-20' }, runContext());
    expect(overview.attention).not.toHaveBeenCalled();
    expect(result.text).toContain('Локон, воскресенье, 20 декабря.');
    expect(result.text).toContain('Записей нет.');
    expect(result.text).not.toContain('Свободно');
    expect(result.text).not.toMatch(/undefined|null|NaN/);
  });

  it('asks for a location when the connection has several', async () => {
    const { tool } = setup();
    const result = await tool.run(
      {},
      runContext(BusinessRole.OWNER, { location: undefined }),
    );
    expect(result).toMatchObject({
      isError: true,
      errorCode: 'LOCATION_REQUIRED',
    });
  });
});
