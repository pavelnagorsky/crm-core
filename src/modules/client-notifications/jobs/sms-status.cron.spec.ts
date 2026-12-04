import {
  Prisma,
  SmsConnectionStatus,
  SmsMessage,
  SmsMessageKind,
  SmsMessageStatus,
  SmsProviderKind,
} from '@prisma/client';
import { SmsConnectionFacade } from '../../sms-connection/sms-connection.facade.js';
import { SmsFailureService } from '../services/sms-failure.service.js';
import { SmsMessageService } from '../services/sms-message.service.js';
import { SmsStatusCron } from './sms-status.cron.js';

const sent = (id: string, kind: SmsMessageKind = SmsMessageKind.REMINDER) =>
  ({
    id,
    kind,
    bookingId: `b-${id}`,
    providerMessageId: `p-${id}`,
    reminderKey: '2026-12-03T10:00:00.000Z|2026-12-02T09:00:00.000Z',
  }) as SmsMessage;

const tx = {} as Prisma.TransactionClient;

function setup(pending: SmsMessage[], statuses: Map<string, string>) {
  const messages = {
    locationsAwaitingStatus: vi.fn().mockResolvedValue(['l1']),
    awaitingStatus: vi.fn().mockResolvedValue(pending),
    markFinal: vi.fn().mockResolvedValue(true),
    transaction: vi.fn(
      async (run: (client: Prisma.TransactionClient) => unknown) => run(tx),
    ),
  };
  const gateway = { statuses: vi.fn().mockResolvedValue(statuses) };
  const connections = {
    active: vi.fn().mockResolvedValue({
      status: SmsConnectionStatus.ACTIVE,
      provider: SmsProviderKind.ROCKET_SMS,
      sender: 'Lotos',
      gateway,
    }),
  };
  const failures = { publish: vi.fn().mockResolvedValue(undefined) };
  const cron = new SmsStatusCron(
    messages as unknown as SmsMessageService,
    connections as unknown as SmsConnectionFacade,
    failures as unknown as SmsFailureService,
  );
  return { cron, messages, gateway, failures };
}

describe('SmsStatusCron', () => {
  it('stores final statuses', async () => {
    const now = new Date('2026-12-02T10:00:00Z');
    const { cron, messages, failures } = setup(
      [sent('1'), sent('2'), sent('3', SmsMessageKind.SELF_BOOKED), sent('4')],
      new Map([
        ['p-1', SmsMessageStatus.DELIVERED],
        ['p-2', SmsMessageStatus.NOT_DELIVERED],
        ['p-3', SmsMessageStatus.DELIVERED],
        ['p-4', SmsMessageStatus.SENT],
      ]),
    );
    await expect(cron.run(now)).resolves.toBe(3);
    expect(messages.awaitingStatus).toHaveBeenCalledWith(
      'l1',
      SmsProviderKind.ROCKET_SMS,
      new Date('2026-11-30T10:00:00Z'),
      500,
    );
    expect(messages.markFinal).toHaveBeenCalledWith(
      '2',
      SmsMessageStatus.NOT_DELIVERED,
      now,
      tx,
    );
    expect(messages.markFinal).toHaveBeenCalledTimes(3);
    // Not delivered: the failure is published in the transaction of the final status.
    expect(failures.publish).toHaveBeenCalledTimes(1);
    expect(failures.publish).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({ id: '2' }),
    );
  });

  it('asks 50 ids at a time', async () => {
    const pending = Array.from({ length: 120 }, (_, i) => sent(String(i)));
    const { cron, gateway } = setup(pending, new Map());
    await cron.run();
    expect(gateway.statuses.mock.calls.map(([ids]) => ids.length)).toEqual([
      50, 50, 20,
    ]);
  });
});
