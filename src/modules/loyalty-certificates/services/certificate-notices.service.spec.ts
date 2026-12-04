import { LoyaltyAccountStatus, SmsMessageKind } from '@prisma/client';
import { EmailTemplate } from '../../notifications/enums/email-template.enum.js';
import { certificateRow, d } from '../testing/certificate.factory.js';
import { CertificateNoticesService } from './certificate-notices.service.js';

function setup(row = certificateRow()) {
  const tx = { marker: 'tx' };
  const db = {
    loyaltyAccount: { findUnique: vi.fn().mockResolvedValue(row) },
    $transaction: vi.fn(),
  };
  const loyalty = {
    publicUrl: vi.fn((token: string) => `https://klendo.by/c/${token}`),
  };
  const clientNotifications = {
    queueCertificateSms: vi.fn().mockResolvedValue({ id: 'sms1' }),
    certificateEmailEnabled: vi.fn().mockResolvedValue(true),
    hasCertificateSms: vi.fn().mockResolvedValue(false),
    smsReady: vi.fn(),
  };
  const notifications = {
    enqueue: vi.fn().mockResolvedValue({ id: 'mail1' }),
    hasCertificateEmail: vi.fn().mockResolvedValue(false),
  };
  const locations = { findNames: vi.fn().mockResolvedValue(new Map()) };
  const handled = new Set<string>();
  const inbox = {
    claim: vi.fn(
      async (_tx: unknown, message: { id: string }, consumer: string) => {
        const key = `${message.id}:${consumer}`;
        if (handled.has(key)) return false;
        handled.add(key);
        return true;
      },
    ),
  };
  const service = new CertificateNoticesService(
    db as never,
    loyalty as never,
    clientNotifications as never,
    notifications as never,
    locations as never,
    inbox as never,
  );
  return { service, tx, db, clientNotifications, notifications, inbox };
}

const event = {
  accountId: 'a1',
  amount: '15.00',
  locationId: 'l2',
  paymentOperationId: 'op1',
};

describe('redeemed', () => {
  it('goes to the client of the certificate by SMS and email, from the location of the payment', async () => {
    const { service, clientNotifications, notifications } = setup();
    expect(await service.redeemed(event)).toEqual({ sms: true, email: true });
    expect(clientNotifications.queueCertificateSms).toHaveBeenCalledWith(
      {
        kind: SmsMessageKind.CERTIFICATE_REDEEMED,
        accountId: 'a1',
        locationId: 'l2',
        phone: '+375291112233',
        clientName: 'Анна Смирнова',
        values: {
          amount: '15 BYN',
          balance: '35 BYN',
          validUntil: '10.12.2026',
          code: 'K7M-4QX2',
          link: 'https://klendo.by/c/Ab3dE7kQ9z',
        },
      },
      undefined,
    );
    expect(clientNotifications.certificateEmailEnabled).toHaveBeenCalledWith(
      'l2',
      SmsMessageKind.CERTIFICATE_REDEEMED,
    );
    const notification = notifications.enqueue.mock.calls[0][0];
    expect(notification.emailTemplate).toBe(EmailTemplate.CERTIFICATE_REDEEMED);
    expect(notification.toEmail()).toMatchObject({
      to: 'anna@example.test',
      data: {
        locationId: 'l2',
        validUntil: '10 декабря 2026',
        amount: '15 BYN',
        balance: '35 BYN',
        recipientFirstName: 'Анна',
      },
    });
  });

  it('a certificate without a client gets no automatic notice', async () => {
    const { service, clientNotifications, notifications } = setup(
      certificateRow({ client: null, clientId: null }),
    );
    expect(await service.redeemed(event)).toEqual({ sms: false, email: false });
    expect(clientNotifications.queueCertificateSms).not.toHaveBeenCalled();
    expect(notifications.enqueue).not.toHaveBeenCalled();
  });

  it('an unknown certificate is skipped', async () => {
    const { service, db, notifications } = setup();
    db.loyaltyAccount.findUnique.mockResolvedValue(null);
    expect(await service.redeemed(event)).toEqual({ sms: false, email: false });
    expect(notifications.enqueue).not.toHaveBeenCalled();
  });

  it('SMS off (the facade queues nothing) and email on: only the email goes', async () => {
    const { service, clientNotifications } = setup();
    clientNotifications.queueCertificateSms.mockResolvedValue(null);
    expect(await service.redeemed(event)).toEqual({ sms: false, email: true });
  });

  it('email off: no email, the SMS still goes', async () => {
    const { service, clientNotifications, notifications } = setup();
    clientNotifications.certificateEmailEnabled.mockResolvedValue(false);
    expect(await service.redeemed(event)).toEqual({ sms: true, email: false });
    expect(notifications.enqueue).not.toHaveBeenCalled();
  });

  it('a client without an email gets no email, one without a phone no SMS', async () => {
    const withoutEmail = setup(
      certificateRow({
        client: {
          id: 'c1',
          firstName: 'Анна',
          lastName: 'С',
          phone: '+375291112233',
          email: null,
        },
      }),
    );
    expect(await withoutEmail.service.redeemed(event)).toEqual({
      sms: true,
      email: false,
    });
    const withoutPhone = setup(
      certificateRow({
        client: {
          id: 'c1',
          firstName: 'Анна',
          lastName: 'С',
          phone: '',
          email: 'a@b.by',
        },
      }),
    );
    expect(await withoutPhone.service.redeemed(event)).toEqual({
      sms: false,
      email: true,
    });
    expect(
      withoutPhone.clientNotifications.queueCertificateSms,
    ).not.toHaveBeenCalled();
  });

  it('the subscriber queues the notice in one transaction at the payment location', async () => {
    const { service, db, tx, clientNotifications } = setup();
    db.$transaction.mockImplementation(
      async (run: (client: typeof tx) => unknown) => run(tx),
    );
    db.loyaltyAccount.findUnique.mockRejectedValue(new Error('not the tx'));
    (tx as Record<string, unknown>).loyaltyAccount = {
      findUnique: vi.fn().mockResolvedValue(certificateRow()),
    };
    await service.onRedeemed({
      id: 'ev1',
      locationId: 'l2',
      data: { accountId: 'a1', amount: '15.00', paymentOperationId: 'op1' },
    } as never);
    expect(clientNotifications.queueCertificateSms).toHaveBeenCalled();
  });

  it('a redelivered event sends nothing twice', async () => {
    const { service, db, tx, clientNotifications, notifications, inbox } =
      setup();
    db.$transaction.mockImplementation(
      async (run: (client: typeof tx) => unknown) => run(tx),
    );
    (tx as Record<string, unknown>).loyaltyAccount = {
      findUnique: vi.fn().mockResolvedValue(certificateRow()),
    };
    const message = {
      id: 'ev1',
      locationId: 'l2',
      data: { accountId: 'a1', amount: '15.00', paymentOperationId: 'op1' },
    } as never;
    await service.onRedeemed(message);
    await service.onRedeemed(message);
    expect(inbox.claim).toHaveBeenCalledTimes(2);
    expect(inbox.claim).toHaveBeenCalledWith(
      tx,
      message,
      'loyalty-certificates.events',
    );
    expect(clientNotifications.queueCertificateSms).toHaveBeenCalledTimes(1);
    expect(notifications.enqueue).toHaveBeenCalledTimes(1);
  });

  it('a failure rejects, so the queue delivers the event again', async () => {
    const { service, db, tx } = setup();
    db.$transaction.mockImplementation(
      async (run: (client: typeof tx) => unknown) => run(tx),
    );
    (tx as Record<string, unknown>).loyaltyAccount = {
      findUnique: vi.fn().mockRejectedValue(new Error('db down')),
    };
    await expect(
      service.onRedeemed({
        id: 'ev1',
        locationId: 'l2',
        data: { accountId: 'a1', amount: '15.00', paymentOperationId: 'op1' },
      } as never),
    ).rejects.toThrow('db down');
  });
});

describe('expiring', () => {
  it('goes from the sale location with the balance, inside the transaction', async () => {
    const { service, tx, clientNotifications, notifications } = setup();
    const row = certificateRow({ balance: d('35.00'), soldLocationId: 'l1' });
    expect(await service.expiring(row, tx as never)).toEqual({
      sms: true,
      email: true,
    });
    expect(clientNotifications.queueCertificateSms).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: SmsMessageKind.CERTIFICATE_EXPIRING,
        locationId: 'l1',
        values: expect.objectContaining({
          amount: '35 BYN',
          balance: '35 BYN',
        }),
      }),
      tx,
    );
    expect(notifications.enqueue.mock.calls[0][0].emailTemplate).toBe(
      EmailTemplate.CERTIFICATE_EXPIRING,
    );
    expect(notifications.enqueue.mock.calls[0][1]).toBe(tx);
  });

  it('once per certificate: an earlier SMS or email is the mark', async () => {
    const bySms = setup();
    bySms.clientNotifications.hasCertificateSms.mockResolvedValue(true);
    expect(
      await bySms.service.expiring(certificateRow(), bySms.tx as never),
    ).toEqual({
      sms: false,
      email: false,
    });
    expect(
      bySms.clientNotifications.queueCertificateSms,
    ).not.toHaveBeenCalled();
    const byEmail = setup();
    byEmail.notifications.hasCertificateEmail.mockResolvedValue(true);
    expect(
      await byEmail.service.expiring(certificateRow(), byEmail.tx as never),
    ).toEqual({
      sms: false,
      email: false,
    });
    expect(byEmail.notifications.enqueue).not.toHaveBeenCalled();
    expect(byEmail.notifications.hasCertificateEmail).toHaveBeenCalledWith(
      'a1',
      EmailTemplate.CERTIFICATE_EXPIRING,
      byEmail.tx,
    );
  });

  it('a certificate without a client, or no longer ACTIVE, gets nothing', async () => {
    const { service, tx, clientNotifications } = setup();
    expect(
      await service.expiring(
        certificateRow({ client: null, clientId: null }),
        tx as never,
      ),
    ).toEqual({ sms: false, email: false });
    expect(
      await service.expiring(
        certificateRow({ status: LoyaltyAccountStatus.USED }),
        tx as never,
      ),
    ).toEqual({ sms: false, email: false });
    expect(clientNotifications.queueCertificateSms).not.toHaveBeenCalled();
  });
});
