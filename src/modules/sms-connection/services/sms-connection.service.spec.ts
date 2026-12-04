import { BadRequestException } from '@nestjs/common';
import {
  SmsConnection,
  SmsConnectionStatus,
  SmsProviderKind,
  SmsReminderKind,
} from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { createSmsGateway } from '../../../shared/sms/create-sms-gateway.js';
import { SmsErrorCode } from '../../../shared/sms/enums/sms-error-code.enum.js';
import { SmsServiceError } from '../../../shared/sms/enums/sms-service-error.enum.js';
import { DomainEventPublisher } from '../../domain-events/services/domain-event-publisher.service.js';
import { SmsServiceFailed } from '../events/sms-connection.events.js';
import { SmsConnectionFacade } from '../sms-connection.facade.js';
import { SmsConnectionService } from './sms-connection.service.js';
import { SmsCredentialsCipher } from './sms-credentials-cipher.service.js';

vi.mock('../../../shared/sms/create-sms-gateway.js', () => ({
  createSmsGateway: vi.fn(),
}));

const NOW = new Date('2026-12-02T10:00:00Z');
const LOCATION = 'location-1';

describe('SmsConnectionService', () => {
  const gateway = {
    check: vi.fn(),
    send: vi.fn(),
    statuses: vi.fn(),
    balance: vi.fn(),
  };
  const updateMany = vi.fn();
  const tx = {
    smsConnection: { upsert: vi.fn(), updateMany },
    locationSmsReminder: { count: vi.fn(), createMany: vi.fn() },
  };
  const db = {
    smsConnection: {
      findUnique: vi.fn(),
      deleteMany: vi.fn(),
      updateMany,
      count: vi.fn(),
    },
    $transaction: vi.fn(async (run: (client: typeof tx) => unknown) => run(tx)),
  };
  const cipher = {
    encrypt: vi.fn((plain: string) => `enc(${plain})`),
    decrypt: vi.fn((stored: string) => {
      const match = /^enc\((.*)\)$/.exec(stored);
      if (!match)
        throw new Error('Unsupported state or unable to authenticate data');
      return match[1];
    }),
  };
  const publisher = { publish: vi.fn().mockResolvedValue('event-1') };
  /** Calls of SmsServiceFailed: the location and the data. */
  const failures = () =>
    publisher.publish.mock.calls
      .filter(([, type]) => type === SmsServiceFailed)
      .map(([, , input]) => [
        input.locationId,
        input.data.provider,
        input.data.error,
      ]);
  const service = new SmsConnectionService(
    db as unknown as DatabaseService,
    cipher as unknown as SmsCredentialsCipher,
    publisher as unknown as DomainEventPublisher,
  );
  const facade = new SmsConnectionFacade(service);

  function stored(overrides: Partial<SmsConnection> = {}): SmsConnection {
    return {
      id: 'connection-1',
      locationId: LOCATION,
      provider: SmsProviderKind.ROCKET_SMS,
      login: '190000000',
      secret: 'enc(hash)',
      sender: 'SALON',
      status: SmsConnectionStatus.ACTIVE,
      checkedAt: NOW,
      connectedById: 'user-0',
      failureNotifiedAt: null,
      lowBalanceNotifiedAt: null,
      createdAt: NOW,
      updatedAt: NOW,
      ...overrides,
    };
  }

  const input = {
    provider: SmsProviderKind.ROCKET_SMS,
    login: '190000000',
    secret: 'hash2',
    sender: 'SALON',
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(createSmsGateway).mockReturnValue(gateway);
    gateway.check.mockResolvedValue({
      ok: true,
      senders: [
        { name: 'SALON', ready: true },
        { name: 'NEW', ready: false },
      ],
    });
    gateway.balance.mockResolvedValue({
      sms: 100,
      money: '5.00',
      credits: '5.00',
    });
    tx.smsConnection.upsert.mockImplementation(
      async ({ create }: { create: Partial<SmsConnection> }) => stored(create),
    );
    tx.locationSmsReminder.count.mockResolvedValue(0);
    db.smsConnection.findUnique.mockResolvedValue(null);
    db.smsConnection.updateMany.mockResolvedValue({ count: 1 });
  });

  describe('check', () => {
    it('returns the sender names', async () => {
      await expect(
        service.check(LOCATION, {
          provider: SmsProviderKind.SMS_ASSISTENT,
          login: 'l',
          secret: 's',
        }),
      ).resolves.toHaveLength(2);
      expect(createSmsGateway).toHaveBeenCalledWith(
        SmsProviderKind.SMS_ASSISTENT,
        { login: 'l', secret: 's' },
      );
    });

    it('uses the stored secret for the same provider and login', async () => {
      db.smsConnection.findUnique.mockResolvedValue(stored());
      await service.check(LOCATION, {
        provider: SmsProviderKind.ROCKET_SMS,
        login: '190000000',
      });
      expect(createSmsGateway).toHaveBeenCalledWith(
        SmsProviderKind.ROCKET_SMS,
        { login: '190000000', secret: 'hash' },
      );
    });

    it('needs the secret for another login', async () => {
      db.smsConnection.findUnique.mockResolvedValue(stored());
      await expect(
        service.check(LOCATION, {
          provider: SmsProviderKind.ROCKET_SMS,
          login: 'other',
        }),
      ).rejects.toThrow('secret is required');
    });

    it.each([
      [SmsErrorCode.AUTH_FAILED, 'SMS_AUTH_FAILED'],
      [SmsErrorCode.UNAVAILABLE, 'SMS_PROVIDER_UNAVAILABLE'],
    ])('a refused check %s is %s', async (error, code) => {
      gateway.check.mockResolvedValue({ ok: false, error });
      await expect(
        service.check(LOCATION, {
          provider: SmsProviderKind.ROCKET_SMS,
          login: 'l',
          secret: 's',
        }),
      ).rejects.toMatchObject({ errorCode: code });
    });
  });

  describe('connect', () => {
    it('stores the encrypted secret and creates the default reminders on the first connection', async () => {
      const result = await service.connect(LOCATION, input, 'user-1', NOW);

      expect(tx.smsConnection.upsert).toHaveBeenCalledWith({
        where: { locationId: LOCATION },
        create: expect.objectContaining({
          locationId: LOCATION,
          secret: 'enc(hash2)',
          sender: 'SALON',
          status: SmsConnectionStatus.ACTIVE,
          checkedAt: NOW,
          connectedById: 'user-1',
          failureNotifiedAt: null,
        }),
        update: expect.objectContaining({
          secret: 'enc(hash2)',
          failureNotifiedAt: null,
        }),
      });
      expect(tx.locationSmsReminder.createMany).toHaveBeenCalledWith({
        data: [
          {
            locationId: LOCATION,
            position: 1,
            enabled: false,
            kind: SmsReminderKind.DAYS_AT_TIME,
            days: 1,
            time: '12:00',
          },
          {
            locationId: LOCATION,
            position: 2,
            enabled: false,
            kind: SmsReminderKind.HOURS_BEFORE,
            hours: 1,
          },
        ],
        skipDuplicates: true,
      });
      expect(result.balance).toEqual({
        sms: 100,
        money: '5.00',
        credits: '5.00',
      });
    });

    it('keeps the reminders a location already has', async () => {
      tx.locationSmsReminder.count.mockResolvedValue(2);
      await service.connect(LOCATION, input, 'user-1', NOW);
      expect(tx.locationSmsReminder.createMany).not.toHaveBeenCalled();
    });

    it('allows no sender name yet', async () => {
      await service.connect(
        LOCATION,
        { ...input, sender: null },
        'user-1',
        NOW,
      );
      expect(tx.smsConnection.upsert).toHaveBeenCalled();
    });

    it.each(['NEW', 'OTHER'])(
      'refuses sender %s that is not ready',
      async (sender) => {
        await expect(
          service.connect(LOCATION, { ...input, sender }, 'user-1', NOW),
        ).rejects.toMatchObject({ errorCode: 'SMS_SENDER_NOT_AVAILABLE' });
        expect(db.$transaction).not.toHaveBeenCalled();
      },
    );

    it('checks the login again and saves nothing when it is refused', async () => {
      gateway.check.mockResolvedValue({
        ok: false,
        error: SmsErrorCode.AUTH_FAILED,
      });
      await expect(
        service.connect(LOCATION, input, 'user-1', NOW),
      ).rejects.toBeInstanceOf(AppException);
      expect(db.$transaction).not.toHaveBeenCalled();
    });

    it('keeps the stored secret for the same provider and login', async () => {
      db.smsConnection.findUnique.mockResolvedValue(stored());
      await service.connect(
        LOCATION,
        { ...input, secret: undefined, sender: 'SALON' },
        'user-1',
        NOW,
      );
      expect(createSmsGateway).toHaveBeenCalledWith(
        SmsProviderKind.ROCKET_SMS,
        {
          login: '190000000',
          secret: 'hash',
        },
      );
      expect(cipher.encrypt).toHaveBeenCalledWith('hash');
    });

    it.each([
      ['no connection', null],
      ['another login', stored({ login: '190000001' })],
      ['another provider', stored({ provider: SmsProviderKind.SMS_ASSISTENT })],
    ])('requires the secret with %s', async (_name, existing) => {
      db.smsConnection.findUnique.mockResolvedValue(existing);
      await expect(
        service.connect(
          LOCATION,
          { ...input, secret: undefined },
          'user-1',
          NOW,
        ),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(gateway.check).not.toHaveBeenCalled();
    });
  });

  describe('facade', () => {
    it('active gives the gateway with the decrypted secret', async () => {
      db.smsConnection.findUnique.mockResolvedValue(stored());
      await expect(facade.active(LOCATION)).resolves.toEqual({
        gateway,
        provider: SmsProviderKind.ROCKET_SMS,
        sender: 'SALON',
        status: SmsConnectionStatus.ACTIVE,
      });
      expect(createSmsGateway).toHaveBeenCalledWith(
        SmsProviderKind.ROCKET_SMS,
        {
          login: '190000000',
          secret: 'hash',
        },
      );
    });

    it('active is null without a connection', async () => {
      await expect(facade.active(LOCATION)).resolves.toBeNull();
    });

    it('a secret that cannot be read makes the connection AUTH_FAILED', async () => {
      db.smsConnection.findUnique.mockResolvedValue(
        stored({ secret: 'other key' }),
      );
      await expect(facade.active(LOCATION)).resolves.toMatchObject({
        status: SmsConnectionStatus.AUTH_FAILED,
      });
      expect(db.smsConnection.updateMany).toHaveBeenCalledWith({
        where: { locationId: LOCATION, status: SmsConnectionStatus.ACTIVE },
        data: { status: SmsConnectionStatus.AUTH_FAILED },
      });
      expect(failures()).toEqual([
        [LOCATION, SmsProviderKind.ROCKET_SMS, SmsServiceError.AUTH_FAILED],
      ]);
    });

    it('a refused login stops sending; staff hear once per breakdown', async () => {
      await facade.serviceFailed(
        LOCATION,
        SmsProviderKind.ROCKET_SMS,
        SmsServiceError.AUTH_FAILED,
      );
      expect(db.smsConnection.updateMany).toHaveBeenCalledWith({
        where: { locationId: LOCATION, status: SmsConnectionStatus.ACTIVE },
        data: { status: SmsConnectionStatus.AUTH_FAILED },
      });
      expect(db.smsConnection.updateMany).toHaveBeenCalledWith({
        where: {
          locationId: LOCATION,
          provider: SmsProviderKind.ROCKET_SMS,
          failureNotifiedAt: null,
        },
        data: { failureNotifiedAt: expect.any(Date) },
      });
      expect(failures()).toHaveLength(1);

      // Another worker, or the next message: the breakdown was told already.
      db.smsConnection.updateMany.mockResolvedValue({ count: 0 });
      await facade.serviceFailed(
        LOCATION,
        SmsProviderKind.ROCKET_SMS,
        SmsServiceError.AUTH_FAILED,
      );
      expect(failures()).toHaveLength(1);
    });

    it('no money keeps the connection active and tells staff', async () => {
      await facade.serviceFailed(
        LOCATION,
        SmsProviderKind.SMS_ASSISTENT,
        SmsServiceError.NO_MONEY,
      );
      expect(db.smsConnection.updateMany).toHaveBeenCalledExactlyOnceWith({
        where: {
          locationId: LOCATION,
          provider: SmsProviderKind.SMS_ASSISTENT,
          failureNotifiedAt: null,
        },
        data: { failureNotifiedAt: expect.any(Date) },
      });
      expect(failures()).toEqual([
        [LOCATION, SmsProviderKind.SMS_ASSISTENT, SmsServiceError.NO_MONEY],
      ]);
    });

    it('a message that went through ends the breakdown', async () => {
      await facade.serviceWorks(LOCATION);
      expect(db.smsConnection.updateMany).toHaveBeenCalledWith({
        where: { locationId: LOCATION, failureNotifiedAt: { not: null } },
        data: { failureNotifiedAt: null },
      });
    });

    it('view shows the connection without the secret, with the balance', async () => {
      db.smsConnection.findUnique.mockResolvedValue(stored());
      await expect(facade.view(LOCATION)).resolves.toEqual({
        provider: SmsProviderKind.ROCKET_SMS,
        login: '190000000',
        sender: 'SALON',
        status: SmsConnectionStatus.ACTIVE,
        checkedAt: NOW.toISOString(),
        balance: { sms: 100, money: '5.00' },
      });
    });

    it('view does not ask the balance of a refused login', async () => {
      db.smsConnection.findUnique.mockResolvedValue(
        stored({ status: SmsConnectionStatus.AUTH_FAILED }),
      );
      await expect(facade.view(LOCATION)).resolves.toMatchObject({
        status: SmsConnectionStatus.AUTH_FAILED,
        balance: null,
      });
      expect(gateway.balance).not.toHaveBeenCalled();
    });

    it('view is null without a connection', async () => {
      await expect(facade.view(LOCATION)).resolves.toBeNull();
    });

    it.each([
      [1, true],
      [0, false],
    ])('hasActive with %i active is %s', async (count, expected) => {
      db.smsConnection.count.mockResolvedValue(count);
      await expect(facade.hasActive(LOCATION)).resolves.toBe(expected);
    });
  });

  it('disconnect deletes the connection only', async () => {
    await service.disconnect(LOCATION);
    expect(db.smsConnection.deleteMany).toHaveBeenCalledWith({
      where: { locationId: LOCATION },
    });
  });
});
