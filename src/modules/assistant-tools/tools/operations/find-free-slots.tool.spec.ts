import {
  BusinessRole,
  OrderItemType,
  Prisma,
  ServiceKind,
} from '@prisma/client';
import { FindFreeSlotsTool } from './find-free-slots.tool.js';
import { LOCATION_ID, runContext } from './testing/operations-tool-context.js';
import { testLinks } from '../../testing/test-links.js';

const HAIRCUT = '00000000-0000-4000-8000-0000000000c1';
const COLOR = '00000000-0000-4000-8000-0000000000c2';
const YOGA = '00000000-0000-4000-8000-0000000000c3';
const MARIA = '00000000-0000-4000-8000-0000000000a1';
const SESSION = '00000000-0000-4000-8000-0000000000e1';

const SERVICES: Record<
  string,
  { id: string; title: string; kind: ServiceKind }
> = {
  [HAIRCUT]: { id: HAIRCUT, title: 'Стрижка', kind: ServiceKind.INDIVIDUAL },
  [COLOR]: { id: COLOR, title: 'Окрашивание', kind: ServiceKind.INDIVIDUAL },
  [YOGA]: { id: YOGA, title: 'Йога', kind: ServiceKind.GROUP },
};

function setup(ownStaffId?: string, slots = ['14:30', '15:30', '16:00']) {
  const catalog = {
    findServiceById: vi.fn(async (_l: string, id: string) => SERVICES[id]),
  };
  const calendarView = {
    getManualAvailableSlots: vi.fn(async () => [
      { date: '2026-12-22', slots: slots.map((time) => ({ time })) },
    ]),
  };
  const bookings = {
    sessionSeats: vi.fn(
      async () => new Map([[SESSION, { seatsLeft: 5, heldForWaitlist: 0 }]]),
    ),
    previewPrice: vi.fn(async (_l: string, dto: { serviceIds: string[] }) => ({
      serviceTotal: new Prisma.Decimal(
        dto.serviceIds.length === 2 ? '95' : '45',
      ),
      items: dto.serviceIds.map(() => ({
        type: OrderItemType.SERVICE,
        staffId: MARIA,
        staffName: 'Мария',
      })),
    })),
  };
  const access = {
    readStaffId: vi.fn(async () => ownStaffId),
    createStaffId: vi.fn(async () => ownStaffId),
  };
  const groupSessions = {
    listForStaff: vi.fn(async () => [
      {
        id: SESSION,
        staffId: MARIA,
        staffName: 'Анна',
        seats: 12,
        startAt: new Date('2026-12-22T16:00:00Z'),
        endAt: new Date('2026-12-22T17:00:00Z'),
      },
      {
        id: 'past',
        staffId: MARIA,
        staffName: 'Анна',
        seats: 12,
        startAt: new Date('2026-12-22T06:00:00Z'),
        endAt: new Date('2026-12-22T07:00:00Z'),
      },
    ]),
  };
  const tool = new FindFreeSlotsTool(
    catalog as never,
    calendarView as never,
    bookings as never,
    access as never,
    groupSessions as never,
    testLinks(),
  );
  return { tool, calendarView, bookings, groupSessions };
}

const base = { days: 1, page: 1 };

describe('FindFreeSlotsTool', () => {
  it('lists future starts with the staff member and the booking price', async () => {
    const { tool, calendarView, bookings } = setup();
    const result = await tool.run(
      { ...base, service_ids: [HAIRCUT] },
      runContext(),
    );
    expect(calendarView.getManualAvailableSlots).toHaveBeenCalledWith(
      LOCATION_ID,
      expect.objectContaining({
        serviceIds: [HAIRCUT],
        from: '2026-12-22',
        to: '2026-12-22',
      }),
      undefined,
    );
    // 14:30 is already past at 15:00: only two starts are priced, as the booking dialog prices them.
    expect(bookings.previewPrice).toHaveBeenCalledTimes(2);
    expect(bookings.previewPrice).toHaveBeenCalledWith(
      LOCATION_ID,
      expect.objectContaining({
        serviceIds: [HAIRCUT],
        startAt: '2026-12-22T15:30:00',
      }),
      { cabinet: true, ownStaffId: undefined },
    );
    expect(result.text.replace(/\u00a0/g, ' ').split('\n')).toEqual([
      'Свободное время: Стрижка. Локон, 22 декабря.',
      `вт 22 декабря 15:30 - Мария, 45,00 BYN [start_at=2026-12-22T15:30 staff_id=${MARIA} service_id=${HAIRCUT} total=45.00]`,
      `вт 22 декабря 16:00 - Мария, 45,00 BYN [start_at=2026-12-22T16:00 staff_id=${MARIA} service_id=${HAIRCUT} total=45.00]`,
      'Показано 2 из 2.',
      `Проверить: https://klendo.by/app/locations/${LOCATION_ID}/calendar?date=2026-12-22`,
    ]);
  });

  it('keeps services in a row with staff per line and the total', async () => {
    const { tool } = setup(undefined, ['16:00']);
    const result = await tool.run(
      { ...base, service_ids: [HAIRCUT, COLOR] },
      runContext(),
    );
    expect(result.text).toContain(
      `[start_at=2026-12-22T16:00 staff_ids=${MARIA},${MARIA} service_ids=${HAIRCUT},${COLOR} total=95.00]`,
    );
  });

  it('looks only at the own time of a master', async () => {
    const { tool, calendarView } = setup(MARIA);
    const result = await tool.run(
      { ...base, service_ids: [HAIRCUT] },
      runContext(BusinessRole.STAFF),
    );
    expect(calendarView.getManualAvailableSlots).toHaveBeenCalledWith(
      LOCATION_ID,
      expect.anything(),
      MARIA,
    );
    expect(result.text).toContain('Только ваше время');
  });

  it('keeps only the asked hours', async () => {
    const { tool, bookings } = setup(undefined, ['16:00', '17:00', '18:30']);
    const result = await tool.run(
      {
        ...base,
        service_ids: [HAIRCUT],
        time_from: '17:00',
        time_to: '18:00',
      },
      runContext(),
    );
    expect(bookings.previewPrice).toHaveBeenCalledOnce();
    expect(result.text).toContain('22 декабря 17:00');
    const morning = await tool.run(
      { ...base, service_ids: [YOGA], time_to: '12:00' },
      runContext(),
    );
    expect(morning.text).not.toContain('group_session_id');
  });

  it('says there is no free time', async () => {
    const { tool, bookings } = setup(undefined, []);
    const result = await tool.run(
      { ...base, service_ids: [HAIRCUT] },
      runContext(),
    );
    expect(bookings.previewPrice).not.toHaveBeenCalled();
    expect(result.text).toContain('Свободного времени нет.');
  });

  it.each([
    [0, 'мест нет, все 12 заняты'],
    [1, 'мест нет: свободные ждут людей из листа ожидания'],
  ])('offers no seat of a full class, %d held', async (held, words) => {
    const { tool, bookings } = setup();
    bookings.sessionSeats.mockResolvedValue(
      new Map([[SESSION, { seatsLeft: 0, heldForWaitlist: held }]]),
    );
    const result = await tool.run(
      { ...base, service_ids: [YOGA] },
      runContext(),
    );
    expect(result.text).toContain(words);
  });

  it('lists the future sessions of a class with free seats', async () => {
    const { tool, groupSessions } = setup();
    const result = await tool.run(
      { ...base, service_ids: [YOGA] },
      runContext(),
    );
    expect(groupSessions.listForStaff).toHaveBeenCalledWith(
      expect.objectContaining({ locationId: LOCATION_ID, serviceId: YOGA }),
    );
    expect(result.text).toContain(
      `вт 22 декабря 19:00-20:00, ведёт Анна: свободно 5 из 12 мест. [group_session_id=${SESSION}]`,
    );
    expect(result.text).not.toContain('past');
  });

  it('refuses a class mixed with other services', async () => {
    const { tool } = setup();
    const result = await tool.run(
      { ...base, service_ids: [YOGA, HAIRCUT] },
      runContext(),
    );
    expect(result).toMatchObject({ isError: true, errorCode: 'INVALID_INPUT' });
  });
});
