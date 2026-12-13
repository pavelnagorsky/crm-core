import { LoyaltyAccount, LoyaltyEntry, Prisma } from '@prisma/client';
import { AuditActorRole } from '../audit/enums/audit-actor-role.enum.js';
import { BrandCounterService } from '../brand/counters/brand-counter.service.js';
import { RecordingPublisher } from '../domain-events/testing/recording-publisher.js';
import { CertificateRedeemed } from './events/loyalty.events.js';
import { ValidityUnit } from './enums/validity-unit.enum.js';
import { LoyaltyAccountStatus } from './enums/loyalty-account-status.enum.js';
import { LoyaltyEntryKind } from './enums/loyalty-entry-kind.enum.js';
import { LoyaltyAccountWithLocations } from './interfaces/loyalty-account-with-locations.interface.js';
import { LoyaltyAccountType } from './enums/loyalty-account-type.enum.js';
import { ChangeAccountClientInput } from './interfaces/change-account-client-input.interface.js';
import { ExtendAccountInput } from './interfaces/extend-account-input.interface.js';
import { LoyaltyEntryMeta } from './interfaces/loyalty-entry-meta.interface.js';
import { RedeemInput } from './interfaces/redeem-input.interface.js';
import { RefundToAccountInput } from './interfaces/refund-to-account-input.interface.js';
import { ReverseRedeemInput } from './interfaces/reverse-redeem-input.interface.js';
import { VoidLoyaltyAccountInput } from './interfaces/void-loyalty-account-input.interface.js';
import { LoyaltyLedgerFacade } from './loyalty-ledger.facade.js';
import { AbonementLedgerService } from './services/abonement-ledger.service.js';
import { CertificateLedgerService } from './services/certificate-ledger.service.js';
import { LoyaltyJournalService } from './services/loyalty-journal.service.js';

const CERTIFICATE = LoyaltyAccountType.CERTIFICATE;

const d = (value: string) => new Prisma.Decimal(value);
const actor = { id: 'user-1', name: 'Anna', role: AuditActorRole.OWNER };
const { ACTIVE, USED, EXPIRED, VOIDED } = LoyaltyAccountStatus;
const {
  ISSUE,
  REDEEM,
  REDEEM_REVERSAL,
  REFUND,
  CLIENT_LINKED,
  EXTEND,
  EXPIRE,
  VOID,
} = LoyaltyEntryKind;

type Row = Record<string, unknown>;
type Where = Record<string, unknown>;

/** Matches the few Prisma filters the ledger uses. */
function matches(row: Row, where: Where = {}): boolean {
  return Object.entries(where).every(([key, condition]) => {
    const value = row[key];
    if (
      condition !== null &&
      typeof condition === 'object' &&
      !(condition instanceof Date)
    ) {
      const filter = condition as Record<string, unknown>;
      if ('in' in filter) return (filter.in as unknown[]).includes(value);
      if ('notIn' in filter)
        return !(filter.notIn as unknown[]).includes(value);
      if ('not' in filter) return value !== filter.not;
      if ('gt' in filter) return (value as Date) > (filter.gt as Date);
      return false;
    }
    return value === condition;
  });
}

/** An in-memory transaction with the LoyaltyAccount and LoyaltyEntry calls the ledger makes. */
function fakeDb() {
  const accounts: (LoyaltyAccount & { locationIds: string[] })[] = [];
  const entries: LoyaltyEntry[] = [];
  let ids = 0;
  const withLocations = (
    account: (typeof accounts)[number],
  ): LoyaltyAccountWithLocations => {
    const { locationIds, ...rest } = account;
    return {
      ...rest,
      locations: locationIds.map((locationId) => ({ locationId })),
    };
  };
  const latest = (where: Where) =>
    entries
      .filter((entry) => matches(entry as unknown as Row, where))
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0] ?? null;
  const tx = {
    $queryRaw: vi.fn(async () => []),
    loyaltyAccount: {
      findMany: async ({ where }: { where: Where }) =>
        accounts
          .filter((a) => matches(a as unknown as Row, where))
          .map(withLocations),
      findUnique: async ({ where }: { where: Where }) =>
        accounts.find((a) => matches(a as unknown as Row, where)) ?? null,
      create: async ({
        data,
      }: {
        data: Row & {
          locations?: { createMany: { data: { locationId: string }[] } };
        };
      }) => {
        const { locations, ...rest } = data;
        const account = {
          ...(rest as unknown as LoyaltyAccount),
          id: `acc-${++ids}`,
          clientId: null,
          clientLinkedAt: null,
          voidedAt: null,
          voidReason: null,
          createdAt: new Date(),
          updatedAt: new Date(),
          locationIds:
            locations?.createMany.data.map((row) => row.locationId) ?? [],
        };
        accounts.push(account);
        return withLocations(account);
      },
      update: async ({ where, data }: { where: { id: string }; data: Row }) => {
        const account = accounts.find((a) => a.id === where.id)!;
        Object.assign(account, data);
        return withLocations(account);
      },
    },
    loyaltyEntry: {
      findFirst: async ({ where }: { where: Where }) => latest(where),
      findMany: async ({ where }: { where: Where }) =>
        entries.filter((entry) => matches(entry as unknown as Row, where)),
      createMany: async ({ data }: { data: Row[] }) => {
        for (const row of data)
          entries.push({
            ...(row as unknown as LoyaltyEntry),
            id: `e-${++ids}`,
          });
        return { count: data.length };
      },
      aggregate: async ({ where }: { where: Where }) => {
        const rows = entries.filter((entry) =>
          matches(entry as unknown as Row, where),
        );
        return {
          _sum: {
            amount: rows.reduce((sum, entry) => sum.plus(entry.amount), d('0')),
          },
          _max: {
            occurredAt: rows.reduce<Date | null>(
              (max, entry) =>
                !max || entry.occurredAt > max ? entry.occurredAt : max,
              null,
            ),
          },
        };
      },
    },
  };
  return { tx, accounts, entries };
}

function setup() {
  const db = fakeDb();
  let serial = 0;
  const counters = {
    next: vi.fn(async () => ++serial),
  } as unknown as BrandCounterService;
  const events = new RecordingPublisher();
  const journalService = new LoyaltyJournalService();
  const certificates = new CertificateLedgerService(counters, journalService);
  const facade = new LoyaltyLedgerFacade(
    journalService,
    events.publisher,
    certificates,
    new AbonementLedgerService(counters, journalService),
    {} as never,
  );
  type Tx = Prisma.TransactionClient;
  // The certificate journal: the certificate ledger and the ledger facade for type CERTIFICATE.
  const ledger = {
    issueCertificate: certificates.issue.bind(certificates),
    voidForSale: facade.voidForSale.bind(facade),
    redeem: (tx: Tx, input: Omit<RedeemInput, 'brandId'>) =>
      facade.redeem(tx, CERTIFICATE, { ...input, brandId: 'brand' }),
    reverseRedeem: (tx: Tx, input: ReverseRedeemInput) =>
      facade.reverseRedeem(tx, CERTIFICATE, input),
    refund: (tx: Tx, input: RefundToAccountInput) => facade.refund(tx, CERTIFICATE, input),
    voidAccount: (tx: Tx, input: VoidLoyaltyAccountInput) =>
      facade.voidAccount(tx, CERTIFICATE, input),
    expire: (tx: Tx, accountId: string, meta: LoyaltyEntryMeta) =>
      facade.expire(tx, CERTIFICATE, accountId, meta),
    extend: (tx: Tx, input: ExtendAccountInput) => facade.extend(tx, CERTIFICATE, input),
    changeClient: (tx: Tx, input: ChangeAccountClientInput) =>
      facade.changeClient(tx, CERTIFICATE, input),
  };
  const tx = db.tx as unknown as Prisma.TransactionClient;
  const issue = (amount = '100.00') =>
    ledger.issueCertificate(tx, {
      brandId: 'brand',
      terms: {
        templateId: 't1',
        name: 'Подарок',
        amount: d(amount),
        validityValue: 6,
        validityUnit: ValidityUnit.MONTH,
        forServices: true,
        forProducts: true,
        allLocations: false,
        locationIds: ['l1', 'l2'],
        terms: 'terms',
      },
      currency: 'BYN',
      soldLocationId: 'l1',
      timezone: 'Europe/Minsk',
      orderId: 'sale',
      orderItemId: `line-${db.accounts.length + 1}`,
      sellerStaffId: null,
      issuedAt: new Date('2026-11-25T09:00:00Z'),
      actor,
    });
  const payment = (
    accountId: string,
    paymentId: string,
    clientId: string | null,
    amount = '30.00',
  ) => ({
    accountId,
    amount: d(amount),
    paymentId,
    paymentOperationId: `op-${paymentId}`,
    replacedAmount: null as Prisma.Decimal | null,
    orderId: 'visit',
    bookingId: 'booking',
    locationId: 'l2',
    occurredAt: new Date('2026-12-01T10:00:00Z'),
    clientId,
    actor,
  });
  const reversal = (
    accountId: string,
    paymentId: string,
    amount = '30.00',
    keepClientLink = false,
    replacedPaymentIds: string[] = [],
  ) => ({
    ...payment(accountId, paymentId, null, amount),
    reason: 'replaced',
    keepClientLink,
    replacedPaymentIds,
  });
  const journal = (accountId: string) =>
    db.entries
      .filter((entry) => entry.accountId === accountId)
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  /** Balance = sum of lines, last balanceAfter = balance, createdAt strictly increasing. */
  const assertInvariants = (accountId: string) => {
    const account = db.accounts.find((a) => a.id === accountId)!;
    const lines = journal(accountId);
    let sum = d('0');
    for (const [index, entry] of lines.entries()) {
      sum = sum.plus(entry.amount);
      expect(entry.balanceAfter.toFixed(2)).toBe(sum.toFixed(2));
      if (index > 0)
        expect(entry.createdAt.getTime()).toBeGreaterThan(
          lines[index - 1].createdAt.getTime(),
        );
    }
    expect(account.balance.toFixed(2)).toBe(sum.toFixed(2));
    expect(account.balance.gte(0)).toBe(true);
    // No line is dated before the ISSUE of the account.
    for (const entry of lines)
      expect(entry.occurredAt.getTime()).toBeGreaterThanOrEqual(
        account.issuedAt!.getTime(),
      );
  };
  return {
    ...db,
    tx,
    ledger,
    events,
    issue,
    payment,
    reversal,
    journal,
    assertInvariants,
  };
}

const kinds = (lines: LoyaltyEntry[]) =>
  lines.map((line) => [line.kind, line.amount.toFixed(2)]);

describe('loyalty ledger: certificates', () => {
  it('issues a certificate with code, serial number, token, validity and ISSUE', async () => {
    const s = setup();
    const account = await s.issue();
    expect(account.code).toMatch(/^[2-9A-HJKMNP-Z]{7}$/);
    expect(account.publicToken).toMatch(/^[2-9A-HJ-NP-Za-km-np-z]{11}$/);
    expect(account.serialNumber).toBe(1);
    expect(account.status).toBe(ACTIVE);
    expect(account.balance.toFixed(2)).toBe('100.00');
    expect(account.validUntil?.toISOString()).toBe('2027-05-24T00:00:00.000Z');
    expect(account.locations.map((row) => row.locationId)).toEqual([
      'l1',
      'l2',
    ]);
    expect(kinds(s.journal(account.id))).toEqual([[ISSUE, '100.00']]);
    expect((await s.issue()).serialNumber).toBe(2);
    s.assertInvariants(account.id);
  });

  it('redeems, links the order client once and becomes USED at zero', async () => {
    const s = setup();
    const account = await s.issue('60.00');
    const first = await s.ledger.redeem(
      s.tx,
      s.payment(account.id, 'p1', 'anna'),
    );
    expect(first.linkedClient).toBe(true);
    expect(first.account.clientId).toBe('anna');
    const second = await s.ledger.redeem(
      s.tx,
      s.payment(account.id, 'p2', 'boris'),
    );
    expect(second.linkedClient).toBe(false);
    expect(second.account.clientId).toBe('anna');
    expect(second.account.status).toBe(USED);
    expect(kinds(s.journal(account.id))).toEqual([
      [ISSUE, '60.00'],
      [REDEEM, '-30.00'],
      [CLIENT_LINKED, '0.00'],
      [REDEEM, '-30.00'],
    ]);
    s.assertInvariants(account.id);
  });

  it('publishes loyalty.certificate-redeemed with the REDEEM line, in its transaction', async () => {
    const s = setup();
    const account = await s.issue();
    await s.ledger.redeem(s.tx, s.payment(account.id, 'p1', 'anna', '7.5'));
    const event = s.events.expectPublished(CertificateRedeemed, {
      accountId: account.id,
      amount: '7.50',
      paymentOperationId: 'op-p1',
    });
    expect(event.tx).toBe(s.tx);
    expect(event.input.locationId).toBe('l2');
    expect(event.input.subject).toEqual({
      type: 'LOYALTY_ACCOUNT',
      id: account.id,
    });
  });

  it('a replacement that spends the same amount does not tell the client again', async () => {
    const s = setup();
    const account = await s.issue();
    await s.ledger.redeem(s.tx, {
      ...s.payment(account.id, 'p2', 'anna'),
      replacedAmount: d('30.00'),
    });
    s.events.expectNotPublished(CertificateRedeemed);
    await s.ledger.redeem(s.tx, {
      ...s.payment(account.id, 'p3', 'anna', '20.00'),
      replacedAmount: d('30.00'),
    });
    s.events.expectPublished(CertificateRedeemed, { amount: '20.00' });
  });

  it('does not link without an order client', async () => {
    const s = setup();
    const account = await s.issue();
    const result = await s.ledger.redeem(
      s.tx,
      s.payment(account.id, 'p1', null),
    );
    expect(result.linkedClient).toBe(false);
    expect(result.account.clientId).toBeNull();
  });

  it('reverses a payment back to ACTIVE and removes the link it made', async () => {
    const s = setup();
    const account = await s.issue('30.00');
    await s.ledger.redeem(s.tx, s.payment(account.id, 'p1', 'anna'));
    const reversed = await s.ledger.reverseRedeem(
      s.tx,
      s.reversal(account.id, 'p1'),
    );
    expect(reversed.status).toBe(ACTIVE);
    expect(reversed.clientId).toBeNull();
    expect(kinds(s.journal(account.id)).slice(-2)).toEqual([
      [REDEEM_REVERSAL, '30.00'],
      [CLIENT_LINKED, '0.00'],
    ]);
    s.assertInvariants(account.id);
  });

  it('keeps the link when asked, after a manual link, or with another active payment of the client', async () => {
    const s = setup();
    const keep = await s.issue();
    await s.ledger.redeem(s.tx, s.payment(keep.id, 'p1', 'anna'));
    expect(
      (
        await s.ledger.reverseRedeem(
          s.tx,
          s.reversal(keep.id, 'p1', '30.00', true),
        )
      ).clientId,
    ).toBe('anna');

    const manual = await s.issue();
    await s.ledger.redeem(s.tx, s.payment(manual.id, 'p2', 'anna'));
    await s.ledger.changeClient(s.tx, {
      accountId: manual.id,
      clientId: 'anna',
      reason: null,
      occurredAt: new Date(),
      actor,
    });
    await s.ledger.changeClient(s.tx, {
      accountId: manual.id,
      clientId: 'boris',
      reason: 'передарили',
      occurredAt: new Date(),
      actor,
    });
    expect(
      (await s.ledger.reverseRedeem(s.tx, s.reversal(manual.id, 'p2')))
        .clientId,
    ).toBe('boris');

    const twice = await s.issue();
    await s.ledger.redeem(s.tx, s.payment(twice.id, 'p3', 'anna'));
    await s.ledger.redeem(s.tx, s.payment(twice.id, 'p4', 'anna'));
    expect(
      (await s.ledger.reverseRedeem(s.tx, s.reversal(twice.id, 'p3'))).clientId,
    ).toBe('anna');
    // p4 was made after the link; reversing it never unlinks.
    expect(
      (await s.ledger.reverseRedeem(s.tx, s.reversal(twice.id, 'p4'))).clientId,
    ).toBe('anna');
    for (const id of [keep.id, manual.id, twice.id]) s.assertInvariants(id);
  });

  it('writes a reversal or refund into EXPIRED and VOIDED off at once', async () => {
    const s = setup();
    const account = await s.issue('50.00');
    await s.ledger.redeem(s.tx, s.payment(account.id, 'p1', null, '20.00'));
    const expired = await s.ledger.expire(s.tx, account.id, {
      occurredAt: new Date('2027-05-25T00:00:00Z'),
      actor: { name: 'Автоматически', role: AuditActorRole.SYSTEM },
    });
    expect(expired.account.status).toBe(EXPIRED);
    const back = await s.ledger.reverseRedeem(
      s.tx,
      s.reversal(account.id, 'p1', '20.00'),
    );
    expect(back.status).toBe(EXPIRED);
    expect(back.balance.isZero()).toBe(true);
    expect(kinds(s.journal(account.id)).slice(-3)).toEqual([
      [EXPIRE, '-30.00'],
      [REDEEM_REVERSAL, '20.00'],
      [EXPIRE, '-20.00'],
    ]);
    // extension returns everything burnt since the last extension
    const extended = await s.ledger.extend(s.tx, {
      accountId: account.id,
      validUntil: '2027-12-31',
      reason: 'просьба клиента',
      occurredAt: new Date(),
      actor,
    });
    expect(extended.status).toBe(ACTIVE);
    expect(extended.balance.toFixed(2)).toBe('50.00');
    expect(s.journal(account.id).at(-1)).toMatchObject({
      kind: EXTEND,
      validUntilTo: new Date('2027-12-31T00:00:00Z'),
    });

    const voided = await s.ledger.voidAccount(s.tx, {
      accountId: account.id,
      reason: 'ошибка',
      occurredAt: new Date(),
      refundAmount: null,
      locationId: 'l1',
      actor,
    });
    expect(voided.account.status).toBe(VOIDED);
    const refunded = await s.ledger.refund(s.tx, {
      accountId: account.id,
      amount: d('5.00'),
      paymentId: 'r1',
      orderId: 'visit',
      bookingId: null,
      locationId: 'l2',
      occurredAt: new Date(),
      reason: 'возврат',
      actor,
    });
    expect(refunded.status).toBe(VOIDED);
    expect(kinds(s.journal(account.id)).slice(-2)).toEqual([
      [REFUND, '5.00'],
      [VOID, '-5.00'],
    ]);
    expect(
      (
        await s.ledger.voidAccount(s.tx, {
          accountId: account.id,
          reason: 'again',
          occurredAt: new Date(),
          refundAmount: null,
          locationId: null,
          actor,
        })
      ).changed,
    ).toBe(false);
    s.assertInvariants(account.id);
  });

  it('refuses an extension that is not later', async () => {
    const s = setup();
    const account = await s.issue();
    await expect(
      s.ledger.extend(s.tx, {
        accountId: account.id,
        validUntil: '2027-05-24',
        reason: 'x',
        occurredAt: new Date(),
        actor,
      }),
    ).rejects.toMatchObject({ errorCode: 'CERTIFICATE_EXTEND_NOT_LATER' });
  });

  it('voids the certificates of a voided sale only when all are untouched', async () => {
    const s = setup();
    const untouched = await s.issue();
    const used = await s.issue();
    await s.ledger.redeem(s.tx, s.payment(used.id, 'p1', null, '1.00'));
    await expect(
      s.ledger.voidForSale(s.tx, {
        orderId: 'sale',
        reason: 'ошибка кассы',
        occurredAt: new Date(),
        actor,
      }),
    ).rejects.toMatchObject({
      errorCode: 'CERTIFICATE_ALREADY_USED',
      payload: { accountIds: [used.id] },
    });
    expect(s.journal(untouched.id)).toHaveLength(1);

    await s.ledger.reverseRedeem(s.tx, s.reversal(used.id, 'p1', '1.00'));
    await expect(
      s.ledger.voidForSale(s.tx, {
        orderId: 'sale',
        reason: 'ошибка кассы',
        occurredAt: new Date(),
        actor,
      }),
    ).rejects.toMatchObject({ errorCode: 'CERTIFICATE_ALREADY_USED' });

    const s2 = setup();
    const a = await s2.issue();
    const b = await s2.issue('25.00');
    const voided = await s2.ledger.voidForSale(s2.tx, {
      orderId: 'sale',
      reason: 'ошибка кассы',
      occurredAt: new Date(),
      actor,
    });
    expect(voided.map((row) => row.status)).toEqual([VOIDED, VOIDED]);
    expect(kinds(s2.journal(b.id))).toEqual([
      [ISSUE, '25.00'],
      [VOID, '-25.00'],
    ]);
    s2.assertInvariants(a.id);
    s2.assertInvariants(b.id);
  });

  it('refuses a manual client change on VOIDED and ignores the same client', async () => {
    const s = setup();
    const account = await s.issue();
    const change = (clientId: string | null) =>
      s.ledger.changeClient(s.tx, {
        accountId: account.id,
        clientId,
        reason: null,
        occurredAt: new Date(),
        actor,
      });
    expect((await change(null)).changed).toBe(false);
    expect((await change('anna')).account.clientId).toBe('anna');
    await s.ledger.voidAccount(s.tx, {
      accountId: account.id,
      reason: 'x',
      occurredAt: new Date(),
      refundAmount: null,
      locationId: null,
      actor,
    });
    await expect(change(null)).rejects.toMatchObject({
      errorCode: 'CERTIFICATE_VOIDED',
    });
  });

  // Valid through 2027-05-24 in Minsk: the day after starts at 2027-05-24T21:00Z.
  const AFTER_LAST_DAY = new Date('2027-06-10T10:00:00Z');
  const refundAt = (accountId: string, occurredAt: Date, amount = '10.00') => ({
    accountId,
    amount: d(amount),
    paymentId: 'r1',
    orderId: 'visit',
    bookingId: null,
    locationId: 'l2',
    occurredAt,
    reason: 'возврат',
    actor,
  });

  it('expires a credit after the last valid day at once, with the credit date', async () => {
    const s = setup();
    const account = await s.issue('30.00');
    await s.ledger.redeem(s.tx, s.payment(account.id, 'p1', null));
    const refunded = await s.ledger.refund(
      s.tx,
      refundAt(account.id, AFTER_LAST_DAY),
    );
    expect(refunded.status).toBe(EXPIRED);
    expect(refunded.balance.isZero()).toBe(true);
    const lines = s.journal(account.id).slice(-2);
    expect(kinds(lines)).toEqual([
      [REFUND, '10.00'],
      [EXPIRE, '-10.00'],
    ]);
    for (const line of lines) expect(line.occurredAt).toEqual(AFTER_LAST_DAY);
    // A credit within the validity (a reversal of a payment of that day) stays usable.
    const second = await s.issue('30.00');
    await s.ledger.redeem(s.tx, s.payment(second.id, 'p2', null));
    const back = await s.ledger.reverseRedeem(
      s.tx,
      s.reversal(second.id, 'p2'),
    );
    expect(back.status).toBe(ACTIVE);
    s.assertInvariants(account.id);
    s.assertInvariants(second.id);
  });

  it('dates the expiry no earlier than the latest line of the journal', async () => {
    const s = setup();
    const account = await s.issue('30.00');
    const linkedAt = new Date('2027-06-01T08:00:00Z');
    await s.ledger.changeClient(s.tx, {
      accountId: account.id,
      clientId: 'anna',
      reason: null,
      occurredAt: linkedAt,
      actor,
    });
    const system = { name: 'Автоматически', role: AuditActorRole.SYSTEM };
    await s.ledger.expire(s.tx, account.id, {
      occurredAt: new Date('2027-05-24T21:00:00Z'),
      actor: system,
    });
    expect(s.journal(account.id).at(-1)).toMatchObject({
      kind: EXPIRE,
      occurredAt: linkedAt,
    });
    const plain = await s.issue('30.00');
    await s.ledger.expire(s.tx, plain.id, {
      occurredAt: new Date('2027-05-24T21:00:00Z'),
      actor: system,
    });
    expect(s.journal(plain.id).at(-1)?.occurredAt).toEqual(
      new Date('2027-05-24T21:00:00Z'),
    );
  });

  it('writes the refund amount on the VOID line, dated the refund, not before the latest line', async () => {
    const s = setup();
    const account = await s.issue('50.00');
    await s.ledger.redeem(s.tx, s.payment(account.id, 'p1', null, '10.00'));
    await s.ledger.voidAccount(s.tx, {
      accountId: account.id,
      reason: 'возврат денег',
      occurredAt: new Date('2026-11-28T10:00:00Z'),
      refundAmount: d('20.00'),
      locationId: null,
      actor,
    });
    expect(s.journal(account.id).at(-1)).toMatchObject({
      kind: VOID,
      occurredAt: new Date('2026-12-01T10:00:00Z'),
    });
    expect(s.journal(account.id).at(-1)?.refundAmount?.toFixed(2)).toBe(
      '20.00',
    );

    const plain = await s.issue('30.00');
    await s.ledger.voidAccount(s.tx, {
      accountId: plain.id,
      reason: 'ошибка',
      occurredAt: new Date('2026-11-28T10:00:00Z'),
      refundAmount: null,
      locationId: null,
      actor,
    });
    expect(s.journal(plain.id).at(-1)).toMatchObject({
      kind: VOID,
      occurredAt: new Date('2026-11-28T10:00:00Z'),
      refundAmount: null,
    });
    s.assertInvariants(account.id);
  });

  it('removes the link of a payment kept through replacements when the last one is voided', async () => {
    const s = setup();
    const account = await s.issue();
    await s.ledger.redeem(s.tx, s.payment(account.id, 'p1', 'anna'));
    // p2 replaces p1 with the same certificate: the link stays, no line moves it.
    await s.ledger.reverseRedeem(
      s.tx,
      s.reversal(account.id, 'p1', '30.00', true),
    );
    await s.ledger.redeem(s.tx, s.payment(account.id, 'p2', 'anna'));
    const voided = await s.ledger.reverseRedeem(
      s.tx,
      s.reversal(account.id, 'p2', '30.00', false, ['p1']),
    );
    expect(voided.clientId).toBeNull();
    expect(kinds(s.journal(account.id)).slice(-2)).toEqual([
      [REDEEM_REVERSAL, '30.00'],
      [CLIENT_LINKED, '0.00'],
    ]);

    // A manual link after the payment keeps the client.
    const manual = await s.issue();
    await s.ledger.redeem(s.tx, s.payment(manual.id, 'p3', 'anna'));
    await s.ledger.reverseRedeem(
      s.tx,
      s.reversal(manual.id, 'p3', '30.00', true),
    );
    await s.ledger.redeem(s.tx, s.payment(manual.id, 'p4', 'anna'));
    await s.ledger.changeClient(s.tx, {
      accountId: manual.id,
      clientId: 'boris',
      reason: 'передарили',
      occurredAt: new Date(),
      actor,
    });
    expect(
      (
        await s.ledger.reverseRedeem(
          s.tx,
          s.reversal(manual.id, 'p4', '30.00', false, ['p3']),
        )
      ).clientId,
    ).toBe('boris');
    s.assertInvariants(account.id);
    s.assertInvariants(manual.id);
  });

  it('dates a payment before the sale, and its reversal, at the sale', async () => {
    const s = setup();
    const account = await s.issue('30.00');
    const early = new Date('2026-11-01T10:00:00Z');
    const redeemed = await s.ledger.redeem(s.tx, {
      ...s.payment(account.id, 'p1', 'anna'),
      occurredAt: early,
    });
    expect(redeemed.account.clientLinkedAt).toEqual(account.issuedAt);
    await s.ledger.reverseRedeem(s.tx, {
      ...s.reversal(account.id, 'p1'),
      occurredAt: early,
    });
    for (const line of s.journal(account.id))
      expect(line.occurredAt).toEqual(account.issuedAt);
    s.assertInvariants(account.id);
  });
});
