import { inTransaction } from '../../../../shared/database/transactions/testing/test-database.js';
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
    await inTransaction(db, () =>
      guards.checkSeats(prepared({ id: 'session' })),
    );
    expect(seats.assertClientFree).toHaveBeenCalledWith('session', 'client');
    expect(seats.assertRoom).toHaveBeenCalledWith(
      { id: 'session' },
      { seats: 1, held: 0, allowOverbook: false, fromWaitlist: false },
    );
  });

  it('fails when there is no room', async () => {
    seats.assertRoom.mockRejectedValue(new Error('full'));
    await expect(
      inTransaction(db, () => guards.checkSeats(prepared({ id: 'session' }))),
    ).rejects.toThrow('full');
  });

  it('has nothing to ask about a visit by appointment', async () => {
    await inTransaction(db, () => guards.checkSeats(prepared(null)));
    expect(seats.assertRoom).not.toHaveBeenCalled();
  });
});
