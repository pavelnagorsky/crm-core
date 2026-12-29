import { ClientInviteMarkKind, StaffKind } from '@prisma/client';
import { Claim } from '../../access/enums/claim.enum.js';
import { PermissionAccess } from '../../access/enums/permission-access.enum.js';
import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';
import { TeamBotInvites } from './team-bot-invites.service.js';

const NOW = new Date('2026-12-29T10:00:00Z');
const DAY = '2026-12-30';
const person = (booking: Claim) =>
  ({
    sub: 'olga',
    brandMemberships: [],
    locationMemberships: [{ locationId: 'loc', brandId: 'brand' }],
    permissions: {
      'L:loc': { [booking]: PermissionAccess.READ },
      'G:brand': { [Claim.CLIENT]: PermissionAccess.READ },
    },
  }) as unknown as TokenPayloadDto;
const manager = person(Claim.BOOKING);

const client = (id: string, overrides: object = {}) => ({
  id,
  firstName: id,
  lastName: '',
  visitsCount: 4,
  avgIntervalDays: 20,
  lastVisitDay: '2026-12-01',
  favouriteStaffId: 's1',
  lastStaffId: null,
  ...overrides,
});

function setup(
  options: {
    clients?: object[];
    hidden?: string[];
    free?: object[];
    locations?: number;
    isBooked?: boolean;
    booked?: string[];
  } = {},
) {
  const location = {
    id: 'loc',
    brandId: 'brand',
    name: 'Центр',
    timezone: 'Europe/Minsk',
    personTerm: null,
    resourceTerm: null,
  };
  const board = {
    read: vi.fn().mockResolvedValue({
      staff: [
        {
          id: 's1',
          name: 'Ольга',
          kind: StaffKind.PERSON,
          free: options.free ?? [{ from: '10:00', to: '12:00' }],
        },
      ],
    }),
  };
  const found = options.clients ?? [client('Анна')];
  const candidates = {
    candidates: vi.fn().mockResolvedValue(found),
    find: vi.fn().mockResolvedValue(found[0]),
  };
  const marks = {
    hiddenClients: async () => new Set(options.hidden),
    find: async () => null,
    put: vi.fn(),
    remove: vi.fn(),
  };
  const clients = { findInBrand: vi.fn().mockResolvedValue(found[0]) };
  const assertOpen = vi.fn();
  const clientsWithFutureBooking = vi
    .fn()
    .mockResolvedValue(new Set(options.booked));
  const service = new TeamBotInvites(
    {
      findById: async () => location,
      listByBrand: async () =>
        Array.from({ length: options.locations ?? 1 }, () => location),
    } as never,
    { findName: async () => 'STUDIO 12' } as never,
    { groupOnlyStaffIds: async () => new Set() } as never,
    board as never,
    candidates as never,
    {
      repeatTerms: async () => new Map(),
      clientsWithFutureBooking,
      hasFutureBooking: async () => options.isBooked ?? false,
    } as never,
    marks as never,
    clients as never,
    { phone: async () => ({ phone: null, isHidden: true }) } as never,
    { reach: async () => null } as never,
    { assertOpen } as never,
  );
  return {
    service,
    board,
    candidates,
    marks,
    clients,
    assertOpen,
    clientsWithFutureBooking,
  };
}

describe('TeamBotInvites', () => {
  it('whose time has come, five at a time, without the marked ones', async () => {
    const clients = [
      ...Array.from({ length: 7 }, (_, index) =>
        client(`c${index}`, { lastVisitDay: `2026-12-0${index + 1}` }),
      ),
      client('early', { lastVisitDay: '2026-12-20' }),
      client('marked'),
    ];
    const { service } = setup({ clients, hidden: ['marked'] });
    const first = await service.list('loc', DAY, 0, manager, NOW);
    expect(first.total).toBe(7);
    expect(first.clients.map(({ id }) => id)).toEqual([
      'c6',
      'c5',
      'c4',
      'c3',
      'c2',
    ]);
    const { clients: rest } = await service.list('loc', DAY, 5, manager, NOW);
    expect(rest.map(({ id }) => id)).toEqual(['c1', 'c0']);
  });

  it('not who has a booking ahead or a visit of today', async () => {
    const { service, clientsWithFutureBooking } = setup({ booked: ['Анна'] });
    const { total } = await service.list('loc', DAY, 0, manager, NOW);
    expect(total).toBe(0);
    expect(clientsWithFutureBooking).toHaveBeenCalledWith(
      ['loc'],
      new Date('2026-12-28T21:00:00Z'),
    );
  });

  it('no text for who does not want to hear from the salon', async () => {
    const clients = [client('Анна', { mailingsOptOutAt: NOW })];
    await expect(
      setup({ clients }).service.details('Анна', 'loc', DAY, manager, NOW),
    ).resolves.toMatchObject({ refusesInvites: true, text: null });
  });

  it('nobody is looked for when nobody is free', async () => {
    const { service, candidates } = setup({ free: [] });
    const list = await service.list('loc', DAY, 0, manager, NOW);
    expect(list).toMatchObject({ staff: [], clients: [], total: 0 });
    expect(candidates.candidates).not.toHaveBeenCalled();
  });

  it('a button of a day that has passed opens today', async () => {
    const { service, board } = setup();
    const { day } = await service.list('loc', '2026-12-20', 0, manager, NOW);
    expect(day).toBe('2026-12-29');
    expect(board.read.mock.calls[0][1]).toBe('2026-12-29');
  });

  it('is refused to a master who sees own bookings only', async () => {
    const { service, board } = setup();
    const master = person(Claim.BOOKING_OWN);
    await expect(
      service.list('loc', DAY, 0, master, NOW),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      service.mark('Анна', 'loc', ClientInviteMarkKind.INVITED, master, NOW),
    ).rejects.toMatchObject({ status: 403 });
    expect(board.read).not.toHaveBeenCalled();
  });

  it('the text is signed by the business, with the location when there are several', async () => {
    const details = await setup().service.details(
      'Анна',
      'loc',
      DAY,
      manager,
      NOW,
    );
    expect(details.text).toContain('Это STUDIO 12.');
    const branch = await setup({ locations: 2 }).service.details(
      'Анна',
      'loc',
      DAY,
      manager,
      NOW,
    );
    expect(branch.text).toContain('Это STUDIO 12, Центр.');
  });

  it('no text when the master has no time any more', async () => {
    const { service } = setup({ free: [], isBooked: true });
    await expect(
      service.details('Анна', 'loc', DAY, manager, NOW),
    ).resolves.toMatchObject({ staff: null, text: null, isBooked: true });
  });

  it('marks and unmarks a client of the business', async () => {
    const { service, marks, clients, assertOpen } = setup();
    await service.mark(
      'Анна',
      'loc',
      ClientInviteMarkKind.PAUSED,
      manager,
      NOW,
    );
    expect(marks.put).toHaveBeenCalledWith(
      { clientId: 'Анна', brandId: 'brand' },
      ClientInviteMarkKind.PAUSED,
      'olga',
      NOW,
    );
    await service.unmark('Анна', 'loc', manager, NOW);
    expect(marks.remove).toHaveBeenCalledWith('Анна');
    expect(clients.findInBrand).toHaveBeenCalledTimes(2);
    expect(assertOpen).toHaveBeenCalledTimes(2);
  });
});
