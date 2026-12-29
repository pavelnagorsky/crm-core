import { AiAccessLevel, BusinessRole } from '@prisma/client';
import { ClientSegment } from '../../../clients/enums/client-segment.enum.js';
import { MailingFutureBookingFilter } from '../../../mailings/enums/mailing-future-booking-filter.enum.js';
import { FindClientsTool } from './find-clients.tool.js';
import {
  BRAND,
  LOC_1,
  LOC_2,
  LOC_3,
  insightsContext,
  plain,
  testLinks,
  testLocation,
} from './testing/insights-context.js';

const anna = (id: string, phone: string, lastName: string) => ({
  id,
  firstName: 'Анна',
  lastName,
  phone,
});

function setup() {
  const locationService = {
    listByBrand: vi.fn(async () => [
      testLocation(LOC_1),
      testLocation(LOC_2),
      testLocation(LOC_3),
    ]),
  };
  const clientList = {
    page: vi.fn(async () => ({
      items: [
        {
          client: anna('c1', '+375291112233', 'Ковалёва'),
          activity: {
            visitsCount: 4,
            lastVisitAt: new Date('2026-12-10T09:00:00Z'),
          },
        },
        { client: anna('c2', '+375297778899', 'Петрова'), activity: null },
      ],
      totalItems: 2,
    })),
  };
  const clients = {
    contactsInBrand: vi.fn(
      async () =>
        new Map([
          ['c1', anna('c1', '+375291112233', 'Ковалёва')],
          ['c2', anna('c2', '+375297778899', 'Петрова')],
        ]),
    ),
  };
  const finder = {
    find: vi.fn(async () => ({
      items: [
        {
          ...anna('c1', '', 'Ковалёва'),
          phone: { text: '···-22-33', whole: false },
          visitsCount: 4,
          lastVisitAt: new Date('2026-12-10T09:00:00Z'),
        },
      ],
      totalItems: 1,
    })),
  };
  const phones = {
    reach: vi.fn(async () => ({ all: false, locationIds: [], staffIds: [] })),
    mayTry: vi.fn(async (_userId: string, query: string) => query !== 'over'),
  };
  const mailingAudience = {
    audience: vi.fn(async () => [
      {
        clientId: 'c1',
        locationId: LOC_1,
        lastVisitAt: new Date('2026-09-10T09:00:00Z'),
      },
      {
        clientId: 'c2',
        locationId: LOC_1,
        lastVisitAt: new Date('2026-06-01T09:00:00Z'),
      },
    ]),
  };
  const tool = new FindClientsTool(
    locationService as never,
    clientList as never,
    finder as never,
    phones as never,
    clients as never,
    mailingAudience as never,
    testLinks(),
  );
  return { tool, clientList, finder, mailingAudience };
}

describe('find_clients', () => {
  it('declares a daily page limit', () => {
    expect(setup().tool.dailyLimit).toBe(50);
  });

  it('returns every match of a name with client_id', async () => {
    const { tool, clientList } = setup();
    const result = await tool.run(
      tool.input.parse({ query: 'Анна' }),
      insightsContext(),
    );
    const text = plain(result.text);
    expect(text).toContain(
      'Анна Ковалёва, +375291112233, 4 визита, последний 10 декабря [client_id=c1]',
    );
    expect(text).toContain(
      'Анна Петрова, +375297778899, визитов ещё не было [client_id=c2]',
    );
    expect(text).toContain(
      `Проверить: https://klendo.by/app/brands/${BRAND}/clients`,
    );
    expect(clientList.page).toHaveBeenCalledWith(
      BRAND,
      expect.objectContaining({
        search: 'Анна',
        phone: undefined,
        today: '2026-12-22',
      }),
      1,
      20,
    );
  });

  it('searches phone digits as a phone', async () => {
    const { tool, clientList } = setup();
    await tool.run(
      tool.input.parse({ query: '+375 (29) 111-22-33' }),
      insightsContext(),
    );
    expect(clientList.page).toHaveBeenCalledWith(
      BRAND,
      expect.objectContaining({ search: undefined, phone: '375291112233' }),
      1,
      20,
    );
  });

  it('searches narrowly in the bot for a person without the client base', async () => {
    const { tool, clientList, finder } = setup();
    const result = await tool.run(tool.input.parse({ query: '2233' }), {
      ...insightsContext(
        { [LOC_1]: BusinessRole.STAFF },
        [LOC_1],
        testLocation(LOC_1),
        AiAccessLevel.WRITE,
      ),
      connectionId: null,
    });
    expect(clientList.page).not.toHaveBeenCalled();
    expect(finder.find).toHaveBeenCalledWith(
      expect.objectContaining({
        brandId: BRAND,
        query: '2233',
        locationIds: [LOC_1],
        page: 1,
      }),
    );
    expect(plain(result.text)).toContain(
      'Анна Ковалёва, 4 визита, последний 10 декабря [client_id=c1]',
    );
  });

  it('stops trying whole numbers when the day is over', async () => {
    const { tool, finder } = setup();
    const result = await tool.run(tool.input.parse({ query: 'over' }), {
      ...insightsContext(
        { [LOC_1]: BusinessRole.STAFF },
        [LOC_1],
        testLocation(LOC_1),
        AiAccessLevel.WRITE,
      ),
      connectionId: null,
    });
    expect(result).toMatchObject({ isError: true, errorCode: 'RATE_LIMITED' });
    expect(finder.find).not.toHaveBeenCalled();
  });

  it('keeps the search of the client base for who reads it, also in the bot', async () => {
    const { tool, clientList, finder } = setup();
    await tool.run(tool.input.parse({ query: 'Анна' }), {
      ...insightsContext(),
      connectionId: null,
    });
    expect(clientList.page).toHaveBeenCalled();
    expect(finder.find).not.toHaveBeenCalled();
  });

  it('lists a segment from the latest visit', async () => {
    const { tool, clientList } = setup();
    await tool.run(
      tool.input.parse({ segment: 'sleeping' }),
      insightsContext(),
    );
    expect(clientList.page).toHaveBeenCalledWith(
      BRAND,
      expect.objectContaining({
        segment: ClientSegment.SLEEPING,
        orderBy: expect.anything(),
      }),
      1,
      20,
    );
  });

  it('filters the mailing audience over the connected locations only', async () => {
    const { tool, mailingAudience } = setup();
    const ctx = insightsContext(
      { [LOC_1]: BusinessRole.OWNER, [LOC_2]: BusinessRole.OWNER },
      [LOC_1, LOC_2],
    );
    const result = await tool.run(
      tool.input.parse({ future_booking: 'no', last_visit_to: '2026-10-01' }),
      ctx,
    );
    expect(plain(result.text)).toContain(
      'Клиентов под эти условия: 2. Считаем клиентов с завершённым визитом',
    );
    const lines = plain(result.text)
      .split('\n')
      .filter((line) => line.includes('client_id='));
    expect(lines).toEqual([
      expect.stringMatching(/Петрова.*последний визит 1 июня/),
      expect.stringMatching(/Ковалёва.*последний визит 10 сентября/),
    ]);
    const [context, filters] = mailingAudience.audience.mock
      .calls[0]! as never as [
      { locations: { id: string }[] },
      { futureBooking: MailingFutureBookingFilter; lastVisitTo: string },
    ];
    expect(context.locations.map((location) => location.id)).toEqual([
      LOC_1,
      LOC_2,
    ]);
    expect(filters).toMatchObject({
      futureBooking: MailingFutureBookingFilter.NO,
      lastVisitTo: '2026-10-01',
    });
  });

  it.each([{ segment: 'gone' }, { query: 'Анна' }])(
    'refuses %o together with filters',
    async (search) => {
      const { tool } = setup();
      const mixed = await tool.run(
        tool.input.parse({ ...search, future_booking: 'no' }),
        insightsContext(),
      );
      expect(mixed.errorCode).toBe('INVALID_INPUT');
    },
  );

  it('only counts the clients without a query', async () => {
    const { tool } = setup();
    const { text, errorCode } = await tool.run(
      tool.input.parse({}),
      insightsContext(),
    );
    expect(errorCode).toBeUndefined();
    expect(text).toMatch(/^Всего клиентов в базе бизнеса: \d+\./);
  });
});
