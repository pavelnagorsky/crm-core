import { BusinessRole } from '@prisma/client';
import { BookingStatus } from '../../../bookings/enums/booking-status.enum.js';
import { booking } from '../../../bookings/testing/factories/booking.factory.js';
import { ToolPeriod } from '../../enums/tool-period.enum.js';
import { ListBookingsTool } from './list-bookings.tool.js';
import { LOCATION_ID, runContext } from './testing/operations-tool-context.js';
import { testLinks } from '../../testing/test-links.js';
import { testLocale } from '../../testing/test-locale.js';

const STAFF_ID = '00000000-0000-4000-8000-0000000000a1';

function setup(ownStaffId?: string, totalItems = 34) {
  const items = Array.from({ length: Math.min(totalItems, 20) }, (_, index) =>
    booking({
      id: `b-${index}`,
      startAt: new Date(`2026-12-${23 + (index % 3)}T07:00:00Z`),
      endAt: new Date(`2026-12-${23 + (index % 3)}T08:00:00Z`),
      clientFirstName: 'Анна',
      clientLastName: '',
      version: 2,
    } as never),
  );
  const bookings = { search: vi.fn(async () => ({ items, totalItems })) };
  const access = { readStaffId: vi.fn(async () => ownStaffId) };
  const tool = new ListBookingsTool(
    bookings as never,
    access as never,
    {
      reach: async () => ({ all: false, locationIds: [], staffIds: [] }),
      mayTry: async (_: string, query: string) => query !== 'over',
    } as never,
    testLinks(),
    testLocale(),
  );
  return { tool, bookings };
}

const base = { page: 1 };

describe('ListBookingsTool', () => {
  it('lists a week with future days, 20 a page, with ids at the end', async () => {
    const { tool, bookings } = setup();
    const result = await tool.run(
      {
        ...base,
        period: ToolPeriod.THIS_WEEK,
        status: BookingStatus.CONFIRMED,
      },
      runContext(),
    );
    expect(bookings.search).toHaveBeenCalledWith(
      LOCATION_ID,
      expect.objectContaining({
        startDateFrom: '2026-12-21',
        startDateTo: '2026-12-27',
        status: BookingStatus.CONFIRMED,
        page: 1,
        pageSize: 20,
      }),
      undefined,
      false,
    );
    const lines = result.text.replace(/\u00a0/g, ' ').split('\n');
    expect(lines[0]).toBe(
      'Записи, Локон, 21-27 декабря, статус «Подтверждена».',
    );
    expect(lines[1]).toBe(
      '23 декабря, 10:00-11:00 Анна; Стрижка; Anna; Подтверждена; 50,00 BYN. [booking_id=b-0 version=2 client_id=client]',
    );
    expect(lines.at(-2)).toBe('Показано 20 из 34. Следующая страница: page=2.');
    expect(lines.at(-1)).toBe(
      `Проверить: https://klendo.by/app/locations/${LOCATION_ID}/bookings`,
    );
  });

  it('shows a master only their own visits', async () => {
    const { tool, bookings } = setup(STAFF_ID, 1);
    const result = await tool.run(
      { ...base, period: ToolPeriod.TODAY },
      runContext(BusinessRole.STAFF),
    );
    expect(bookings.search).toHaveBeenCalledWith(
      LOCATION_ID,
      expect.objectContaining({
        startDateFrom: '2026-12-22',
        startDateTo: '2026-12-22',
      }),
      STAFF_ID,
      false,
    );
    expect(result.text).toContain('Только ваши записи');
    // One day: lines start with the time.
    expect(result.text).toContain('\n10:00-11:00 Анна');
  });

  it.each([
    [BusinessRole.STAFF, null, true],
    [BusinessRole.OWNER, null, false],
    [BusinessRole.STAFF, 'conn-1', false],
  ])(
    'lets %s guess no number in the bot (connection %s: narrow %s)',
    async (role, connectionId, narrow) => {
      const { tool, bookings } = setup();
      await tool.run(
        { ...base, search: '2233' },
        runContext(role, { connectionId }),
      );
      expect(bookings.search).toHaveBeenCalledWith(
        LOCATION_ID,
        expect.anything(),
        undefined,
        narrow,
      );
    },
  );

  it('stops trying whole numbers when the day is over, and hints how to search', async () => {
    const { tool, bookings } = setup(undefined, 0);
    const context = runContext(BusinessRole.STAFF, { connectionId: null });
    const over = await tool.run({ ...base, search: 'over' }, context);
    expect(over).toMatchObject({ isError: true, errorCode: 'RATE_LIMITED' });
    expect(bookings.search).not.toHaveBeenCalled();
    const none = await tool.run({ ...base, search: '291' }, context);
    expect(none.text).toContain('по четырём последним цифрам телефона');
  });

  it('looks for a client from today on, and says how to see the past', async () => {
    const { tool, bookings } = setup(undefined, 0);
    const result = await tool.run({ ...base, search: 'Ольга' }, runContext());
    expect(bookings.search).toHaveBeenCalledWith(
      LOCATION_ID,
      expect.objectContaining({
        startDateFrom: '2026-12-22',
        startDateTo: undefined,
      }),
      undefined,
      false,
    );
    expect(result.text).toContain('с сегодняшнего дня, поиск «Ольга»');
    expect(result.text).toContain('Прошедшие - с period=custom');
  });

  it('looks for unanswered requests from today on', async () => {
    const { tool, bookings } = setup();
    await tool.run({ ...base, status: BookingStatus.PENDING }, runContext());
    expect(bookings.search).toHaveBeenCalledWith(
      LOCATION_ID,
      expect.objectContaining({
        startDateFrom: '2026-12-22',
        startDateTo: undefined,
        status: BookingStatus.PENDING,
      }),
      undefined,
      false,
    );
  });

  it('takes the days although period is left out', async () => {
    const { tool, bookings } = setup();
    await tool.run(
      { ...base, client_id: STAFF_ID, from: '2026-12-01', to: '2026-12-10' },
      runContext(),
    );
    expect(bookings.search).toHaveBeenCalledWith(
      LOCATION_ID,
      expect.objectContaining({
        startDateFrom: '2026-12-01',
        startDateTo: '2026-12-10',
      }),
      undefined,
      false,
    );
  });

  it('shows one day without a period and a client', async () => {
    const { tool, bookings } = setup();
    await tool.run(base, runContext());
    expect(bookings.search).toHaveBeenCalledWith(
      LOCATION_ID,
      expect.objectContaining({
        startDateFrom: '2026-12-22',
        startDateTo: '2026-12-22',
      }),
      undefined,
      false,
    );
  });

  it('says so when nothing matches and refuses a broken custom period', async () => {
    const { tool } = setup(undefined, 0);
    const empty = await tool.run(
      { ...base, period: ToolPeriod.TODAY, search: 'Ольга' },
      runContext(),
    );
    expect(empty.text).toContain(
      'Записи, Локон, 22 декабря, поиск «Ольга».\nЗаписей нет.',
    );
    const broken = await tool.run(
      { ...base, period: ToolPeriod.CUSTOM, from: '2026-12-10' },
      runContext(),
    );
    expect(broken).toMatchObject({ isError: true, errorCode: 'INVALID_INPUT' });
  });
});
