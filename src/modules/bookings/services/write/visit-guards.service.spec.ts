import { PreparedBookingCreate } from '../../interfaces/prepared-booking-create.interface.js';
import { VisitGuards } from './visit-guards.service.js';

describe('VisitGuards.checkSeats', () => {
  const seats = { assertClientFree: vi.fn(), assertRoom: vi.fn() };
  const guards = new VisitGuards(
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    seats as never,
    {} as never,
  );
  const db = {} as never;
  const prepared = (session: object | null) =>
    ({
      session,
      client: { known: { id: 'client' } },
      scheduled: { items: [{ people: 1 }] },
      allowOverbook: false,
    }) as unknown as PreparedBookingCreate;

  beforeEach(() => vi.resetAllMocks());

  it('asks what the transaction would ask about the class', async () => {
    await guards.checkSeats(db, prepared({ id: 'session' }));
    expect(seats.assertClientFree).toHaveBeenCalledWith(
      db,
      'session',
      'client',
    );
    expect(seats.assertRoom).toHaveBeenCalledWith(
      db,
      { id: 'session' },
      { seats: 1, held: 0, allowOverbook: false, fromWaitlist: false },
    );
  });

  it('fails when there is no room', async () => {
    seats.assertRoom.mockRejectedValue(new Error('full'));
    await expect(
      guards.checkSeats(db, prepared({ id: 'session' })),
    ).rejects.toThrow('full');
  });

  it('has nothing to ask about a visit by appointment', async () => {
    await guards.checkSeats(db, prepared(null));
    expect(seats.assertRoom).not.toHaveBeenCalled();
  });
});
