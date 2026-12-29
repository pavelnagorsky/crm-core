import { testDb } from '../../../shared/database/transactions/testing/test-database.js';
import { BookingChange } from '../../bookings/enums/booking-change.enum.js';
import { TrafficSource } from '../../booking-traffic/enums/traffic-source.enum.js';
import { ClientAcquisitionSubscriber } from './client-acquisition.subscriber.js';

const createdAt = new Date('2026-11-01T09:00:00.000Z');

function setup({
  acquired = null as string | null,
  owner = 'maria' as string | null,
} = {}) {
  const tx = { $executeRaw: vi.fn() };
  const db = { $transaction: vi.fn(async (run) => run(tx)) };
  const clients = {
    acquiredBy: vi.fn(async () => acquired),
    syncAcquisition: vi.fn(),
  };
  const bookings = {
    clientOf: vi.fn(async () => owner),
    firstBooking: vi.fn(async (clientId: string) =>
      clientId === 'maria'
        ? {
            id: 'b1',
            createdAt,
            trafficSource: TrafficSource.VK,
            trafficSourceDetail: null,
          }
        : null,
    ),
  };
  const subscriber = new ClientAcquisitionSubscriber(
    testDb(db),
    clients as never,
    bookings as never,
  );
  return { subscriber, clients, tx };
}

const message = <T>(data: T) => ({ data }) as never;

describe('ClientAcquisitionSubscriber', () => {
  it('a new booking syncs its client to the first booking', async () => {
    const { subscriber, clients } = setup();

    await subscriber.onBookingAddedOrRemoved(message({ bookingId: 'b2' }));

    expect(clients.syncAcquisition).toHaveBeenCalledExactlyOnceWith('maria', {
      bookingId: 'b1',
      source: TrafficSource.VK,
      detail: null,
      acquiredAt: createdAt,
    });
  });

  it('a moved booking syncs the client it acquired first, then its client now', async () => {
    const { subscriber, clients } = setup({ acquired: 'olga', owner: 'maria' });

    await subscriber.onBookingEdited(
      message({ bookingId: 'b1', changed: [BookingChange.CLIENT] }),
    );

    expect(clients.syncAcquisition.mock.calls.map((call) => call[0])).toEqual([
      'olga',
      'maria',
    ]);
    expect(clients.syncAcquisition.mock.calls[0][1]).toBeNull();
  });

  it('an edit of other fields changes nothing', async () => {
    const { subscriber, clients } = setup();

    await subscriber.onBookingEdited(
      message({
        bookingId: 'b1',
        changed: [BookingChange.TIME, BookingChange.PRICE],
      }),
    );

    expect(clients.syncAcquisition).not.toHaveBeenCalled();
  });

  it('a corrected source syncs the client', async () => {
    const { subscriber, clients } = setup();

    await subscriber.onBookingEdited(
      message({ bookingId: 'b1', changed: [BookingChange.SOURCE] }),
    );

    expect(clients.syncAcquisition).toHaveBeenCalledOnce();
  });

  it('an anonymous booking that acquired nobody syncs nobody', async () => {
    const { subscriber, clients } = setup({ acquired: null, owner: null });

    await subscriber.onBookingAddedOrRemoved(message({ bookingId: 'b1' }));

    expect(clients.syncAcquisition).not.toHaveBeenCalled();
  });
});
