import { Claim } from '../../access/enums/claim.enum.js';
import { PermissionAccess } from '../../access/enums/permission-access.enum.js';
import { TelegramCardKind } from '../../telegram/enums/telegram-card-kind.enum.js';
import { cardRow } from '../../telegram/testing/telegram-rows.js';
import { StaffTomorrowCardBuilder } from './staff-tomorrow-card.builder.js';

const DAY = '2026-12-05';
const NOW = new Date('2026-12-04T17:00:00Z');
const MINSK = 'Europe/Minsk';

const card = cardRow({
  kind: TelegramCardKind.TOMORROW,
  brandId: 'brand',
  locationId: null,
  bookingId: null,
  payload: { day: DAY, timezone: MINSK },
});

type Shift = { from: string; to: string };

function setup(
  shifts: Record<string, Shift | null>,
  options: {
    invites?: boolean;
    off?: string[];
    brand?: string | null;
    bookings?: object[];
    grants?: object;
  } = {},
) {
  const board = {
    read: vi.fn(async (locationId: string) => ({
      day: DAY,
      staff: [
        {
          shift: shifts[locationId],
          bookings: options.bookings ?? [],
          free: [],
        },
      ],
    })),
  };
  const builder = new StaffTomorrowCardBuilder(
    { registerBuilder: vi.fn() } as never,
    {
      principal: async (userId: string) => ({
        sub: userId,
        permissions: { 'L:center': options.grants ?? {} },
      }),
      wanting: async (userIds: string[], locationId: string) =>
        options.off?.includes(locationId) ? [] : userIds,
    } as never,
    { invites: async () => options.invites ?? false } as never,
    {
      listByBrand: async () => [
        { id: 'center', name: 'Центр', timezone: MINSK },
        { id: 'west', name: 'Запад', timezone: MINSK },
        { id: 'warsaw', name: 'Варшава', timezone: 'Europe/Warsaw' },
      ],
    } as never,
    {
      accessProfilesForUser: async () => [
        { id: 's1', locationId: 'center' },
        { id: 's2', locationId: 'west' },
        { id: 's3', locationId: 'warsaw' },
        { id: 's4', locationId: 'other-brand' },
      ],
    } as never,
    board as never,
    { brandName: async () => options.brand ?? null } as never,
    { get: () => ({ domain: 'https://app.example.com' }) } as never,
  );
  return { builder, board };
}

const morning = { from: '09:00', to: '13:00' };
const evening = { from: '14:00', to: '20:00' };

describe('StaffTomorrowCardBuilder', () => {
  it('the locations of the brand in this zone, in the order of the day', async () => {
    const { builder, board } = setup({ center: evening, west: morning });
    await expect(builder.build(card, 'olga', NOW)).resolves.toEqual({
      kind: 'tomorrow',
      data: {
        day: DAY,
        brand: null,
        shifts: [
          {
            location: { id: 'west', name: 'Запад' },
            hours: morning,
            bookings: [],
          },
          {
            location: { id: 'center', name: 'Центр' },
            hours: evening,
            bookings: [],
          },
        ],
        canInvite: false,
        calendarUrl:
          'https://app.example.com/app/locations/west/calendar?date=2026-12-05',
      },
    });
    // Own column only.
    expect(board.read.mock.calls).toEqual([
      ['center', DAY, 's1', NOW],
      ['west', DAY, 's2', NOW],
    ]);
  });

  it('a location with the message off is left out', async () => {
    const { builder } = setup(
      { center: evening, west: morning },
      { off: ['west'] },
    );
    const screen = await builder.build(card, 'olga', NOW);
    expect(screen!.data.shifts.map((shift) => shift.location.id)).toEqual([
      'center',
    ]);
  });

  it.each([
    [
      'answers for own bookings',
      { [Claim.BOOKING_OWN]: PermissionAccess.READ_WRITE },
      true,
    ],
    [
      'answers for everyone',
      { [Claim.BOOKING]: PermissionAccess.READ_WRITE },
      true,
    ],
    ['only reads', { [Claim.BOOKING_OWN]: PermissionAccess.READ }, false],
  ])('a request waits for the one who %s', async (_name, grants, waiting) => {
    const request = {
      time: '15:00',
      title: 'Анна К.',
      note: 'Маникюр',
      waiting: true,
      noShow: false,
      past: false,
    };
    const { builder } = setup(
      { center: evening },
      { bookings: [request, { ...request, waiting: false }], grants },
    );
    const screen = await builder.build(card, 'olga', NOW);
    expect(screen!.data.shifts[0].bookings).toEqual([
      { ...request, waiting },
      { ...request, waiting: false },
    ]);
  });

  it('no shifts tomorrow: nothing comes', async () => {
    const { builder } = setup({ center: null, west: null });
    await expect(builder.build(card, 'olga', NOW)).resolves.toBeNull();
  });
});
