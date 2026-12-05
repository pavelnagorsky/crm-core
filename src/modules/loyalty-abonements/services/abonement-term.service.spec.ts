import { AuditEvent, LoyaltyAccountStatus } from '@prisma/client';
import { AbonementExpired, AbonementStarted } from '../events/abonement.events.js';
import { abonementAccount, d } from '../testing/abonement.factory.js';
import { AbonementTermService } from './abonement-term.service.js';

function setup(reserved = new Map<string, number>()) {
  const loyalty = {
    startAbonement: vi.fn(async (_tx: unknown, input: { startDay: string }) => ({
      account: abonementAccount({ validUntil: new Date(`${input.startDay}T00:00:00Z`) }),
      changed: true,
    })),
    expire: vi.fn(),
  };
  const reserve = { reserved: vi.fn(async (..._args: unknown[]) => reserved) };
  const events = { publish: vi.fn() };
  const tx = { abonementDetails: { findUnique: vi.fn() } };
  const service = new AbonementTermService(loyalty as never, reserve as never, events as never);
  return { service, loyalty, reserve, events, tx };
}

describe('AbonementTermService.startIfDue', () => {
  // Sold 1 March, 30 days to start: deadline 30 March, the term starts on 31 March.
  const notStarted = abonementAccount({ validUntil: null });

  it('starts the term the day after the deadline, dated the start of that day', async () => {
    const t = setup();
    t.tx.abonementDetails.findUnique.mockResolvedValue({
      validFrom: null,
      startDeadline: new Date('2027-03-30T00:00:00Z'),
    });
    const started = await t.service.startIfDue(t.tx as never, notStarted, new Date('2027-03-31T09:00:00Z'));
    expect(started).toBe(true);
    expect(t.loyalty.startAbonement.mock.calls[0][1]).toMatchObject({
      startDay: '2027-03-31',
      occurredAt: new Date('2027-03-30T21:00:00Z'),
    });
    expect(t.events.publish.mock.calls[0][1]).toBe(AbonementStarted);
    expect(t.events.publish.mock.calls[0][2]).toMatchObject({ reason: 'DEADLINE', validFrom: '2027-03-31' });
    expect(t.events.publish.mock.calls[0][5]).toBeNull();
  });

  it('waits on the deadline day itself and leaves a started term alone', async () => {
    const t = setup();
    t.tx.abonementDetails.findUnique.mockResolvedValue({
      validFrom: null,
      startDeadline: new Date('2027-03-30T00:00:00Z'),
    });
    expect(await t.service.startIfDue(t.tx as never, notStarted, new Date('2027-03-30T20:00:00Z'))).toBe(false);
    expect(await t.service.startIfDue(t.tx as never, abonementAccount(), new Date('2027-04-30T20:00:00Z'))).toBe(false);
    expect(t.loyalty.startAbonement).not.toHaveBeenCalled();
  });
});

describe('AbonementTermService.expireIfDue', () => {
  const ended = abonementAccount({ balance: d('3'), validUntil: new Date('2027-01-30T00:00:00Z') });

  it('burns the free visits, keeps the reserved ones, publishes the burnt count', async () => {
    const reserved = new Map([['k1', 1]]);
    const t = setup(reserved);
    t.loyalty.expire.mockResolvedValue({ account: { ...ended, balance: d('1') }, changed: true });
    const after = await t.service.expireIfDue({} as never, ended, new Date('2027-01-31T09:00:00Z'));
    expect(after?.balance.toNumber()).toBe(1);
    const [, accountId, meta, passed] = t.loyalty.expire.mock.calls[0];
    expect(accountId).toBe('a1');
    expect(meta.occurredAt).toEqual(new Date('2027-01-30T21:00:00Z'));
    expect(passed).toBe(reserved);
    expect(t.events.publish.mock.calls[0][1]).toBe(AbonementExpired);
    expect(t.events.publish.mock.calls[0][2]).toEqual({ accountId: 'a1', visits: 2 });
    expect(t.events.publish.mock.calls[0][5]).toMatchObject({ eventType: AuditEvent.ABONEMENT_EXPIRED });
  });

  it('nothing before the day after the last day, nothing for a closed abonement', async () => {
    const t = setup();
    expect(await t.service.expireIfDue({} as never, ended, new Date('2027-01-30T20:00:00Z'))).toBeNull();
    expect(
      await t.service.expireIfDue(
        {} as never,
        { ...ended, status: LoyaltyAccountStatus.USED },
        new Date('2027-02-10T09:00:00Z'),
      ),
    ).toBeNull();
    expect(t.loyalty.expire).not.toHaveBeenCalled();
  });

  it('all visits held: the ledger changes nothing and no event goes out', async () => {
    const t = setup(new Map([['k1', 3]]));
    t.loyalty.expire.mockResolvedValue({ account: ended, changed: false });
    expect(await t.service.expireIfDue({} as never, ended, new Date('2027-01-31T09:00:00Z'))).toBeNull();
    expect(t.events.publish).not.toHaveBeenCalled();
  });
});
