import { Logger } from '@nestjs/common';
import { EmailAudience, EmailCancelReason } from '@prisma/client';
import { inTransaction } from '../../../shared/database/transactions/testing/test-database.js';
import { activeTransaction } from '../../../shared/database/transactions/transaction-context.js';
import { AccessInvitationNotification } from '../messages/access-invitation.notification.js';
import { BookingConfirmedNotification } from '../messages/booking-confirmed.notification.js';
import { ConfirmEmailNotification } from '../messages/confirm-email.notification.js';
import { NotificationsService } from './notifications.service.js';

const outbox = { enqueue: vi.fn() };
const delivery = { isMuted: vi.fn(), sendDirect: vi.fn() };
const log = { findPendingClientIds: vi.fn(), cancel: vi.fn() };
const service = new NotificationsService(
  outbox as never,
  delivery as never,
  log as never,
);
const invitation = new AccessInvitationNotification(
  'member@example.com',
  'https://crm.example/invitation#token=token',
  'Brand',
);
const clientBooking = new BookingConfirmedNotification(
  {
    id: 'booking-1',
    locationId: 'location-1',
    clientEmail: 'client@example.com',
    clientFirstName: 'Client',
    clientLastName: 'Last',
    serviceTitle: 'Haircut',
    performers: [{ label: 'Мастер', names: 'Staff' }],
    personNames: 'Staff',
    startAt: new Date('2026-11-20T10:00:00Z'),
    endAt: new Date('2026-11-20T11:00:00Z'),
    timezone: 'Europe/Minsk',
  },
  'https://crm.example/booking',
  true,
);

beforeEach(() => {
  vi.resetAllMocks();
  delivery.isMuted.mockImplementation(
    (audience: EmailAudience) => audience === EmailAudience.CLIENT,
  );
});

describe('NotificationsService', () => {
  it('queues emails with what they are about', async () => {
    await service.enqueue(clientBooking);
    expect(outbox.enqueue).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        template: 'booking-confirmed',
        to: 'client@example.com',
      }),
      {
        audience: EmailAudience.CLIENT,
        reference: {
          locationId: 'location-1',
          bookingId: 'booking-1',
          validUntil: new Date('2026-11-20T10:00:00Z'),
        },
      },
    );
    expect(delivery.sendDirect).not.toHaveBeenCalled();
  });

  it('sends one-time secrets directly so their content is never stored', async () => {
    const confirm = new ConfirmEmailNotification(
      'owner@example.com',
      'https://crm.example/confirm',
    );
    delivery.sendDirect.mockResolvedValue({ sent: true });
    service.sendSecret(confirm);
    await vi.waitFor(() => expect(delivery.sendDirect).toHaveBeenCalled());
    expect(delivery.sendDirect).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ template: 'confirm-email' }),
      { audience: EmailAudience.ACCOUNT, reference: {} },
    );
    expect(outbox.enqueue).not.toHaveBeenCalled();
  });

  it('logs instead of throwing when a secret email fails', async () => {
    const error = vi
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);
    delivery.sendDirect.mockRejectedValue(new Error('smtp down'));
    expect(() =>
      service.sendSecret(
        new ConfirmEmailNotification(
          'owner@example.com',
          'https://crm.example/c',
        ),
      ),
    ).not.toThrow();
    await vi.waitFor(() => expect(error).toHaveBeenCalled());
    error.mockRestore();
  });

  it('queues inside the caller transaction', async () => {
    const tx = {};
    let queuedIn: unknown;
    outbox.enqueue.mockImplementation(async () => {
      queuedIn = activeTransaction()?.client;
    });
    await inTransaction(tx, () => service.enqueue(invitation));
    expect(queuedIn).toBe(tx);
    expect(outbox.enqueue).toHaveBeenCalledWith(
      expect.objectContaining({ template: 'access-invitation' }),
      expect.objectContaining({ audience: EmailAudience.ACCOUNT }),
    );
  });

  it('reports a failed interactive send to the caller', async () => {
    delivery.sendDirect.mockResolvedValue({ sent: false });
    await expect(service.sendEmail(invitation)).rejects.toMatchObject({
      status: 502,
      errorCode: 'EMAIL_DELIVERY_FAILED',
    });
  });

  it('refuses an interactive client email while client emails are muted', async () => {
    await expect(service.sendEmail(clientBooking)).rejects.toMatchObject({
      status: 503,
    });
    expect(delivery.sendDirect).not.toHaveBeenCalled();
  });

  it('cancels client emails queued before the booking change, in the transaction', async () => {
    const tx = {};
    const changedAt = new Date('2026-12-05T10:00:00.000Z');
    const clients: unknown[] = [];
    log.findPendingClientIds.mockImplementation(async () => {
      clients.push(activeTransaction()?.client);
      return ['m1', 'm2'];
    });
    log.cancel.mockImplementation(async () => {
      clients.push(activeTransaction()?.client);
    });
    await inTransaction(tx, () =>
      service.cancelPendingForBooking('booking-1', changedAt),
    );
    expect(clients).toEqual([tx, tx]);
    expect(log.findPendingClientIds).toHaveBeenCalledWith(
      'booking-1',
      changedAt,
    );
    expect(log.cancel).toHaveBeenCalledWith(
      ['m1', 'm2'],
      EmailCancelReason.BOOKING_CHANGED,
      null,
    );
  });
});
