import { GroupSessionStatus } from '@prisma/client';
import { StaffMoveSessionsService } from './staff-move-sessions.service.js';

const session = (id: string, startAt: string, seats = 10) => ({
  id,
  locationId: 'location-1',
  serviceId: 'yoga',
  staffId: 'anna',
  staffName: 'Анна',
  status: GroupSessionStatus.SCHEDULED,
  openedAt: null,
  startAt: new Date(startAt),
  endAt: new Date(new Date(startAt).getTime() + 60 * 60_000),
  seats,
});

function setup(listed: object[], taken: Record<string, number>) {
  const sessions = { listForStaff: vi.fn(async () => listed) };
  const seats = {
    read: vi.fn(
      async (rows: { id: string }[]) =>
        new Map(rows.map(({ id }) => [id, { taken: taken[id] ?? 0 }])),
    ),
  };
  const locations = {
    getBookingSettings: vi.fn(async () => ({ timezone: 'Europe/Minsk' })),
  };
  const service = new StaffMoveSessionsService(
    sessions as never,
    seats as never,
    locations as never,
  );
  return { service, sessions };
}

const booking = (groupSessionId: string | null) =>
  ({
    locationId: 'location-1',
    groupSessionId,
    items: [{ serviceId: 'yoga' }],
  }) as never;

describe('StaffMoveSessionsService', () => {
  it('lists sessions of the service in the local days, full ones too, without its own', async () => {
    const { service, sessions } = setup(
      [
        session('own', '2026-12-11T16:00:00Z'),
        session('full', '2026-12-12T16:00:00Z', 2),
        session('free', '2026-12-13T16:00:00Z'),
      ],
      { full: 3, free: 4 },
    );
    const list = await service.list(booking('own'), {
      from: '2026-12-11',
      to: '2026-12-13',
    });
    expect(sessions.listForStaff).toHaveBeenCalledWith({
      locationId: 'location-1',
      // Midnight in Minsk (UTC+3).
      startAt: new Date('2026-12-10T21:00:00Z'),
      endAt: new Date('2026-12-13T21:00:00Z'),
      serviceId: 'yoga',
    });
    expect(
      list.map(({ id, seats, seatsTaken }) => [id, seats, seatsTaken]),
    ).toEqual([
      ['full', 2, 3],
      ['free', 10, 4],
    ]);
    expect(list[0]).toMatchObject({ staffName: 'Анна', staffId: 'anna' });
  });

  it('refuses a booking outside a session', async () => {
    const { service } = setup([], {});
    await expect(
      service.list(booking(null), { from: '2026-12-11', to: '2026-12-11' }),
    ).rejects.toMatchObject({
      errorCode: 'BOOKING_NOT_IN_GROUP_SESSION',
    });
  });
});
