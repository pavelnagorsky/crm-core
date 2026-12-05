import { LoyaltyAccountStatus } from '@prisma/client';
import { AbonementNoticesService } from './abonement-notices.service.js';

function row(overrides: Record<string, unknown> = {}) {
  return {
    id: 'a1',
    name: 'Массаж спины x10',
    status: LoyaltyAccountStatus.ACTIVE,
    soldLocationId: 'l1',
    issuedAt: new Date('2026-11-01T09:00:00.000Z'),
    client: {
      firstName: 'Анна',
      lastName: 'Смирнова',
      phone: '+375291112233',
      email: 'anna@example.com',
    },
    counters: [
      {
        id: 'c1',
        initialVisits: 10,
        balance: 3,
        templateLine: {
          removedAt: null,
          services: [
            {
              locationId: 'l1',
              removedAt: null,
              service: { title: 'Массаж спины', status: 'ACTIVE' },
            },
          ],
        },
      },
    ],
    ...overrides,
  };
}

function setup(account: ReturnType<typeof row> | null = row()) {
  const tx = { marker: 'tx' };
  const db = {
    $transaction: vi.fn((run: (client: unknown) => unknown) => run(tx)),
  };
  const abonements = { forNotice: vi.fn().mockResolvedValue(account) };
  const clientNotifications = {
    queueAbonementSms: vi.fn().mockResolvedValue({ id: 'sms1' }),
    abonementEmailEnabled: vi.fn().mockResolvedValue(true),
    hasAbonementSms: vi.fn().mockResolvedValue(false),
  };
  const notifications = {
    enqueue: vi.fn().mockResolvedValue({ id: 'mail1' }),
    hasAbonementEmail: vi.fn().mockResolvedValue(false),
  };
  const locations = {
    findNames: vi.fn().mockResolvedValue(new Map([['l1', 'Центр']])),
  };
  const bookingPages = {
    publishedSlugsByLocation: vi.fn().mockResolvedValue(new Map([['l1', 'salon']])),
  };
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
  const config = { get: vi.fn().mockReturnValue({ domain: 'https://klendo.by' }) };
  const service = new AbonementNoticesService(
    db as never,
    abonements as never,
    clientNotifications as never,
    notifications as never,
    locations as never,
    bookingPages as never,
    inbox as never,
    config as never,
  );
  return { service, tx, clientNotifications, notifications, bookingPages };
}

const data = { accountId: 'a1', visits: 3, validUntil: '2026-12-18' };
const message = (id = 'e1') =>
  ({ id, data, locationId: 'l1' }) as never;

describe('AbonementNoticesService', () => {
  it('tells the client by SMS and email from the sale location', async () => {
    const { service, tx, clientNotifications, notifications } = setup();
    await service.onExpiring(message());
    expect(clientNotifications.queueAbonementSms).toHaveBeenCalledWith(
      {
        accountId: 'a1',
        locationId: 'l1',
        phone: '+375291112233',
        clientName: 'Анна Смирнова',
        values: {
          name: 'Массаж спины x10',
          visits: '3 визита',
          validUntil: '18.12.2026',
          link: 'klendo.by/b/salon',
        },
      },
      tx,
    );
    const notification = notifications.enqueue.mock.calls[0][0];
    expect(notification.emailTemplate).toBe('abonement-expiring');
    expect(notification.toEmail()).toEqual({
      to: 'anna@example.com',
      data: {
        locationId: 'l1',
        accountId: 'a1',
        recipientFirstName: 'Анна',
        abonementName: 'Массаж спины x10',
        remaining: '3 визита',
        validUntil: '18 декабря 2026',
        validAt: 'Центр',
        link: 'https://klendo.by/b/salon',
      },
    });
  });

  it('a redelivered event sends nothing twice', async () => {
    const { service, clientNotifications, notifications } = setup();
    await service.onExpiring(message('e1'));
    await service.onExpiring(message('e1'));
    expect(clientNotifications.queueAbonementSms).toHaveBeenCalledTimes(1);
    expect(notifications.enqueue).toHaveBeenCalledTimes(1);
  });

  it('a second event for the same abonement finds the mark and sends nothing', async () => {
    const { service, clientNotifications, notifications } = setup();
    clientNotifications.hasAbonementSms.mockResolvedValue(true);
    await service.onExpiring(message('e2'));
    expect(clientNotifications.queueAbonementSms).not.toHaveBeenCalled();
    expect(notifications.enqueue).not.toHaveBeenCalled();
  });

  it('sends no link when the location has no booking page', async () => {
    const { service, clientNotifications, notifications, bookingPages } = setup();
    bookingPages.publishedSlugsByLocation.mockResolvedValue(new Map());
    await service.onExpiring(message());
    expect(
      clientNotifications.queueAbonementSms.mock.calls[0][0].values.link,
    ).toBe('');
    expect(notifications.enqueue.mock.calls[0][0].toEmail().data.link).toBeNull();
  });

  it('skips the email when its switch is off, and the channels the client has no address for', async () => {
    const { service, clientNotifications, notifications } = setup(
      row({ client: { firstName: 'Анна', lastName: 'С', phone: '', email: null } }),
    );
    clientNotifications.queueAbonementSms.mockResolvedValue(null);
    await service.onExpiring(message());
    expect(clientNotifications.queueAbonementSms).not.toHaveBeenCalled();
    expect(notifications.enqueue).not.toHaveBeenCalled();
    const off = setup();
    off.clientNotifications.abonementEmailEnabled.mockResolvedValue(false);
    await off.service.onExpiring(message());
    expect(off.notifications.enqueue).not.toHaveBeenCalled();
  });

  it('sends nothing for an abonement that is no longer active', async () => {
    const { service, clientNotifications, notifications } = setup(
      row({ status: LoyaltyAccountStatus.EXPIRED }),
    );
    await service.onExpiring(message());
    expect(clientNotifications.queueAbonementSms).not.toHaveBeenCalled();
    expect(notifications.enqueue).not.toHaveBeenCalled();
  });
});
