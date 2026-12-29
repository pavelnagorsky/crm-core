import { activeTransaction } from '../../../shared/database/transactions/transaction-context.js';
import { LoyaltyAccountStatus, SmsMessageKind } from '@prisma/client';
import { EmailTemplate } from '../../notifications/enums/email-template.enum.js';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { HttpStatus } from '@nestjs/common';
import { testDb } from '../../../shared/database/transactions/testing/test-database.js';
import { certificateRow, d } from '../testing/certificate.factory.js';
import { thrownAsync } from '../testing/thrown.js';
import { CertificateNoticesService } from '../../client-notifications/loyalty/services/certificate-notices.service.js';
import { CertificateSendService } from './certificate-send.service.js';

const NOW = new Date('2026-11-20T09:00:00Z');

function setup(row = certificateRow()) {
  const tx = {};
  const queuedIn: unknown[] = [];
  const queued = <T,>(result: T) =>
    vi.fn().mockImplementation(async () => {
      queuedIn.push(activeTransaction()?.client);
      return result;
    });
  const db = { $transaction: vi.fn(async (run: (client: typeof tx) => unknown) => run(tx)) };
  const loyalty = {
    publicUrl: vi.fn((token: string) => `https://klendo.by/c/${token}`),
    accountDay: vi.fn(() => '2026-11-20'),
  };
  const clientNotifications = {
    smsReady: vi.fn().mockResolvedValue(true),
    queueCertificateSms: queued({ id: 'sms1', kind: 'CERTIFICATE_LINK' }),
  };
  const notifications = { enqueue: queued({ id: 'mail1' }) };
  const locations = {
    findById: vi.fn().mockResolvedValue({ id: 'l2', brandId: 'brand' }),
    findNames: vi.fn().mockResolvedValue(new Map()),
  };
  const reads = { findRow: vi.fn().mockResolvedValue(row) };
  const notices = new CertificateNoticesService(
    testDb(db),
    loyalty as never,
    clientNotifications as never,
    notifications as never,
    locations as never,
    { claim: vi.fn().mockResolvedValue(true) } as never,
  );
  const service = new CertificateSendService(
    locations as never,
    reads as never,
    notices,
    loyalty as never,
  );
  return {
    service,
    tx,
    queuedIn,
    loyalty,
    clientNotifications,
    notifications,
    locations,
    reads,
  };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});
afterEach(() => vi.useRealTimers());

describe('channels', () => {
  it('tells whether SMS are connected at the location', async () => {
    const { service, clientNotifications } = setup();
    expect(await service.channels('l2')).toEqual({ sms: true });
    clientNotifications.smsReady.mockResolvedValue(false);
    expect(await service.channels('l2')).toEqual({ sms: false });
  });

  it('an unknown location is not found', async () => {
    const { service, locations } = setup();
    locations.findById.mockRejectedValue(new Error('Location not found'));
    await expect(service.channels('x')).rejects.toThrow('Location not found');
  });
});

describe('send', () => {
  it('needs a phone or an email, and reads nothing before checking it', async () => {
    const { service, locations } = setup();
    const error = await thrownAsync(() => service.send('l2', 'a1', {}));
    expect(error.errorCode).toBe('VALIDATION_ERROR');
    expect(locations.findById).not.toHaveBeenCalled();
  });

  it('looks for the certificate in the brand of the location of the path', async () => {
    const { service, reads, locations } = setup();
    locations.findById.mockResolvedValue({ id: 'l2', brandId: 'brand-of-l2' });
    await service.send('l2', 'a1', { email: 'friend@example.test' });
    expect(reads.findRow).toHaveBeenCalledWith('brand-of-l2', 'a1');
  });

  it('SMS and email both: the link goes by each channel from the location, in one transaction', async () => {
    const { service, clientNotifications, notifications, tx, queuedIn } =
      setup();
    const result = await service.send('l2', 'a1', {
      phone: '+375291119999',
      email: 'friend@example.test',
    });
    expect(result.sms).toMatchObject({ id: 'sms1' });
    expect(result.emailId).toBe('mail1');
    const [input] = clientNotifications.queueCertificateSms.mock.calls[0];
    expect(queuedIn).toEqual([tx, tx]);
    expect(input).toMatchObject({
      kind: SmsMessageKind.CERTIFICATE_LINK,
      accountId: 'a1',
      locationId: 'l2',
      phone: '+375291119999',
      clientName: null,
    });
    // The face value, the term, the code and the public link.
    expect(input.values).toEqual({
      amount: '50 BYN',
      balance: '35 BYN',
      validUntil: '10.12.2026',
      code: 'K7M-4QX2',
      link: 'https://klendo.by/c/Ab3dE7kQ9z',
    });
    const [notification] = notifications.enqueue.mock.calls[0];
    expect(notification.emailTemplate).toBe(EmailTemplate.CERTIFICATE_LINK);
    const email = notification.toEmail();
    expect(email.to).toBe('friend@example.test');
    expect(email.data).toMatchObject({
      locationId: 'l2',
      accountId: 'a1',
      recipientFirstName: null,
      validUntil: '10 декабря 2026',
      code: 'K7M-4QX2',
      validAt: null,
    });
  });

  it('only a phone: no email; only an email: no SMS', async () => {
    const { service, clientNotifications, notifications } = setup();
    const phoneOnly = await service.send('l2', 'a1', { phone: '+375291119999' });
    expect(phoneOnly.emailId).toBeNull();
    expect(notifications.enqueue).not.toHaveBeenCalled();
    const emailOnly = await service.send('l2', 'a1', { email: 'friend@example.test' });
    expect(emailOnly.sms).toBeNull();
    expect(clientNotifications.queueCertificateSms).toHaveBeenCalledTimes(1);
  });

  it('SMS not connected is 409 and the email is not sent either', async () => {
    const { service, clientNotifications, notifications } = setup();
    clientNotifications.queueCertificateSms.mockRejectedValue(
      new AppException(ErrorCode.SMS_NOT_CONNECTED, HttpStatus.CONFLICT),
    );
    const error = await thrownAsync(() =>
      service.send('l2', 'a1', { phone: '+375291119999', email: 'friend@example.test' }),
    );
    expect(error.errorCode).toBe('SMS_NOT_CONNECTED');
    expect(error.getStatus()).toBe(409);
    expect(notifications.enqueue).not.toHaveBeenCalled();
  });

  it('the address and the number of the client of the certificate greet by name and are logged with it', async () => {
    const { service, clientNotifications, notifications } = setup();
    await service.send('l2', 'a1', {
      phone: '+375291112233',
      email: 'Anna@Example.test',
    });
    expect(clientNotifications.queueCertificateSms.mock.calls[0][0].clientName).toBe(
      'Анна Смирнова',
    );
    expect(notifications.enqueue.mock.calls[0][0].toEmail().data.recipientFirstName).toBe('Анна');
  });

  it('names the locations a certificate valid in some of them works at', async () => {
    const { service, notifications, locations } = setup(
      certificateRow({
        allLocations: false,
        locations: [{ locationId: 'l1' }, { locationId: 'l2' }],
      }),
    );
    locations.findNames.mockResolvedValue(
      new Map([
        ['l1', 'Центр'],
        ['l2', 'Арена'],
      ]),
    );
    await service.send('l2', 'a1', { email: 'friend@example.test' });
    expect(notifications.enqueue.mock.calls[0][0].toEmail().data.validAt).toBe('Арена, Центр');
  });

  it.each([
    [LoyaltyAccountStatus.VOIDED, 'CERTIFICATE_VOIDED'],
    [LoyaltyAccountStatus.EXPIRED, 'CERTIFICATE_EXPIRED'],
    [LoyaltyAccountStatus.USED, 'CERTIFICATE_NOT_USABLE'],
  ])('a %s certificate is not sent: %s', async (status, code) => {
    const { service, clientNotifications, notifications } = setup(
      certificateRow({ status, balance: d('0.00') }),
    );
    const error = await thrownAsync(() =>
      service.send('l2', 'a1', { phone: '+375291119999', email: 'friend@example.test' }),
    );
    expect(error.errorCode).toBe(code);
    expect(clientNotifications.queueCertificateSms).not.toHaveBeenCalled();
    expect(notifications.enqueue).not.toHaveBeenCalled();
  });
});
