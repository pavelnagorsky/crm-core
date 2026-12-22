import { AiAccessLevel, BookingStatus, BusinessRole } from '@prisma/client';
import { Prisma } from '@prisma/client';
import { GetClientTool } from './get-client.tool.js';
import {
  BRAND,
  LOC_1,
  LOC_2,
  insightsContext,
  plain,
  testLinks,
  testLocation,
  withoutClientRead,
} from './testing/insights-context.js';

const CLIENT_ID = '00000000-0000-4000-8000-0000000000c1';
const d = (value: number) => new Prisma.Decimal(value);

function historyRow(
  id: string,
  locationId: string,
  startAt: string,
  status: BookingStatus,
) {
  return {
    row: {
      id,
      locationId,
      status,
      startAt: new Date(startAt),
      services: ['Стрижка'],
      staff: ['Мария'],
      amount: d(40),
      currency: 'BYN',
    },
    locationName: locationId === LOC_1 ? 'Локон' : 'Второй',
    timezone: 'Europe/Minsk',
  };
}

function setup(nextLocationId = LOC_1) {
  const locationService = {
    listByBrand: vi.fn(async () => [
      testLocation(LOC_1),
      testLocation(LOC_2, 'Второй'),
    ]),
  };
  const clients = {
    findInBrand: vi.fn(async () => ({
      id: 'c1',
      firstName: 'Анна',
      lastName: 'Ковалёва',
      phone: '+375291112233',
      email: null,
      bannedAt: null,
      banReason: null,
      notes: 'Аллергия на аммиак',
    })),
  };
  const stats = {
    getStats: vi.fn(async () => ({
      visits: {
        completed: 12,
        cancelled: 2,
        cancelledByClient: 1,
        cancelledByStaff: 1,
        noShows: 1,
        noShowPercent: 6.7,
        firstAt: new Date('2026-03-10T09:00:00Z'),
        lastAt: new Date('2026-12-10T09:00:00Z'),
        averageIntervalDays: 24.5,
      },
      reviews: { count: 2, average: 4.5 },
      nextBooking: {
        id: 'b9',
        locationId: nextLocationId,
        locationName: 'Локон',
        timezone: 'Europe/Minsk',
        startAt: new Date('2026-12-28T08:00:00Z'),
        services: ['Окрашивание'],
        staff: ['Мария'],
        total: d(120),
        currency: 'BYN',
      },
      money: [
        {
          currency: 'BYN',
          total: d(900),
          services: d(850),
          products: d(50),
          averageVisit: d(75),
        },
      ],
      top: {
        staff: [{ title: 'Мария', count: 10 }],
        services: [{ title: 'Стрижка', count: 8 }],
      },
    })),
  };
  const history = {
    bookings: vi.fn(
      async (
        _user: unknown,
        _brand: string,
        _client: string,
        dto: { orderDirection: string },
      ) => ({
        items:
          dto.orderDirection === 'asc'
            ? [
                historyRow(
                  'b9',
                  LOC_1,
                  '2026-12-28T08:00:00Z',
                  BookingStatus.CONFIRMED,
                ),
              ]
            : [
                historyRow(
                  'b1',
                  LOC_1,
                  '2026-12-10T09:00:00Z',
                  BookingStatus.COMPLETED,
                ),
                historyRow(
                  'b2',
                  LOC_2,
                  '2026-12-01T09:00:00Z',
                  BookingStatus.COMPLETED,
                ),
              ],
      }),
    ),
  };
  const loyalty = {
    bonusBalance: vi.fn(async () => 120),
    abonementsFor: vi.fn(async () => [
      {
        name: '10 стрижек',
        lastDay: '2027-03-01',
        counters: [{ total: 10, balance: 4, reserved: 1 }],
      },
    ]),
    findUsableForClient: vi.fn(async () => [
      {
        serialNumber: 15,
        balance: d(50),
        currency: 'BYN',
        validUntil: new Date('2027-05-12T00:00:00Z'),
      },
    ]),
    formatSerial: vi.fn((serial: number) => `№${serial}`),
  };
  const tool = new GetClientTool(
    locationService as never,
    clients as never,
    stats as never,
    history as never,
    loyalty as never,
    testLinks(),
  );
  return { tool, history };
}

describe('get_client', () => {
  it('reads the card: contacts, visits, next booking, money, loyalty and history of connected locations', async () => {
    const { tool } = setup();
    const result = await tool.run(
      tool.input.parse({ client_id: CLIENT_ID }),
      insightsContext(),
    );
    const text = plain(result.text);
    expect(text).not.toMatch(/NaN|undefined|null|—/);
    expect(text).toContain('Анна Ковалёва, +375291112233 [client_id=c1]');
    expect(text).toContain('Заметка: «Аллергия на аммиак» (текст клиента).');
    expect(text).toContain(
      'Визиты во всех филиалах: 12 завершённых, отмен 2 (клиентом 1, салоном 1), неявок 1 (6,7%).',
    );
    expect(text).toContain('Приходит в среднем раз в 24,5 дня.');
    expect(text).toContain('[booking_id=b9]');
    expect(text).toContain(
      'Потрачено: 900,00 BYN - услуги 850,00 BYN, товары 50,00 BYN, в среднем за визит 75,00 BYN.',
    );
    expect(text).toContain('Бонусы: 120.');
    expect(text).toContain('Абонемент «10 стрижек»: свободно 3 из 10 визитов');
    expect(text).toContain(
      'Сертификат №15: остаток 50,00 BYN, действует до 12 мая 2027.',
    );
    expect(text).toContain('[booking_id=b1]');
    expect(text).not.toContain('[booking_id=b2]');
    expect(text).toContain(
      `Проверить: https://klendo.by/app/brands/${BRAND}/clients/c1`,
    );
  });

  it('hides the next booking of a location that is not connected', async () => {
    const { tool } = setup(LOC_2);
    const result = await tool.run(
      tool.input.parse({ client_id: CLIENT_ID }),
      insightsContext(),
    );
    expect(result.text).toContain(
      'Следующая запись - в филиале, который не подключён к ИИ-агенту.',
    );
  });

  it('shows money and history only with access to clients, the card itself to a booking connection', async () => {
    const { tool, history } = setup();
    const roles = { [LOC_1]: BusinessRole.STAFF };
    const readOnly = withoutClientRead(insightsContext(roles));
    const refused = await tool.run(
      tool.input.parse({ client_id: CLIENT_ID }),
      readOnly,
    );
    expect(refused.errorCode).toBe('FORBIDDEN');

    // A booking connection: the booking dialog shows the brand client without money and history.
    const ctx = withoutClientRead(
      insightsContext(roles, [LOC_1], testLocation(LOC_1), AiAccessLevel.WRITE),
    );
    const result = await tool.run(
      tool.input.parse({ client_id: CLIENT_ID }),
      ctx,
    );
    expect(result.isError).toBeUndefined();
    expect(result.text).toContain('Визиты во всех филиалах');
    expect(result.text).not.toContain('Потрачено');
    expect(history.bookings).not.toHaveBeenCalled();
  });
});
