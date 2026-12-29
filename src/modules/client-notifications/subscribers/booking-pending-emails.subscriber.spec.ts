import { testDb } from '../../../shared/database/transactions/testing/test-database.js';
import { activeTransaction } from '../../../shared/database/transactions/transaction-context.js';
import { BookingPendingEmailsSubscriber } from './booking-pending-emails.subscriber.js';

describe('BookingPendingEmailsSubscriber', () => {
  it('cancels the emails queued before the change, in a transaction', async () => {
    const tx = {};
    const db = { $transaction: vi.fn(async (run) => run(tx)) };
    let cancelledIn: unknown;
    const notifications = {
      cancelPendingForBooking: vi.fn(async (..._args: unknown[]) => {
        cancelledIn = activeTransaction()?.client;
      }),
    };
    const subscriber = new BookingPendingEmailsSubscriber(
      testDb(db),
      notifications as never,
    );

    await subscriber.onBookingChanged({
      occurredAt: '2026-12-05T10:00:00.000Z',
      data: { bookingId: 'b1' },
    } as never);

    expect(
      notifications.cancelPendingForBooking,
    ).toHaveBeenCalledExactlyOnceWith(
      'b1',
      new Date('2026-12-05T10:00:00.000Z'),
    );
    expect(cancelledIn).toBe(tx);
  });
});
