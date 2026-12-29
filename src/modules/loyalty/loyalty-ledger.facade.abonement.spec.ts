import { LoyaltyEntry, Prisma } from '@prisma/client';
import {
  inTransaction,
  testDb,
} from '../../shared/database/transactions/testing/test-database.js';
import { AuditActorRole } from '../audit/enums/audit-actor-role.enum.js';
import { BrandCounterService } from '../brand/counters/brand-counter.service.js';
import { AbonementCounterMode } from './enums/abonement-counter-mode.enum.js';
import { AbonementStartMode } from './enums/abonement-start-mode.enum.js';
import { LoyaltyAccountStatus } from './enums/loyalty-account-status.enum.js';
import { LoyaltyEntryKind } from './enums/loyalty-entry-kind.enum.js';
import { ValidityUnit } from './enums/validity-unit.enum.js';
import { AbonementSaleTerms } from './interfaces/abonement-sale-terms.interface.js';
import { LoyaltyAccountType } from './enums/loyalty-account-type.enum.js';
import { ChangeAccountClientInput } from './interfaces/change-account-client-input.interface.js';
import { ExtendAccountInput } from './interfaces/extend-account-input.interface.js';
import { LoyaltyEntryMeta } from './interfaces/loyalty-entry-meta.interface.js';
import { VoidLoyaltyAccountInput } from './interfaces/void-loyalty-account-input.interface.js';
import { LoyaltyLedgerFacade } from './loyalty-ledger.facade.js';
import { AbonementLedgerService } from './services/abonement-ledger.service.js';
import { CertificateLedgerService } from './services/certificate-ledger.service.js';
import { LoyaltyJournalService } from './services/loyalty-journal.service.js';
import { RecordingPublisher } from '../domain-events/testing/recording-publisher.js';
import { AbonementVoided } from './events/loyalty.events.js';

const d = (value: string | number) => new Prisma.Decimal(value);
const actor = { id: 'user-1', name: 'Anna', role: AuditActorRole.OWNER };
const { ACTIVE, USED, EXPIRED, VOIDED } = LoyaltyAccountStatus;
const K = LoyaltyEntryKind;
const ABONEMENT = LoyaltyAccountType.ABONEMENT;

type Row = Record<string, unknown>;
type Where = Record<string, unknown>;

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
      if ('gt' in filter) return (value as Date) > (filter.gt as Date);
      return false;
    }
    return value === condition;
  });
}

/** An in-memory transaction with the calls the abonement paths of the ledger make. */
function fakeDb() {
  const accounts: Row[] = [];
  const details: Row[] = [];
  const counters: Row[] = [];
  const freezes: Row[] = [];
  const entries: LoyaltyEntry[] = [];
  let ids = 0;
  const view = (account: Row) => ({ ...account, locations: [] });
  const sorted = (where: Where) =>
    entries
      .filter((entry) => matches(entry as unknown as Row, where))
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  const tx = {
    $queryRaw: vi.fn(async () => []),
    loyaltyAccount: {
      findMany: async ({ where }: { where: Where }) =>
        accounts.filter((a) => matches(a, where)).map(view),
      create: async ({ data }: { data: Row }) => {
        const {
          abonement,
          counters: nested,
          ...rest
        } = data as Row & {
          abonement: { create: Row };
          counters: { createMany: { data: Row[] } };
        };
        const account = {
          ...rest,
          id: `acc-${++ids}`,
          voidedAt: null,
          voidReason: null,
        };
        accounts.push(account);
        details.push({ ...abonement.create, accountId: account.id });
        for (const counter of nested.createMany.data)
          counters.push({
            ...counter,
            id: `cnt-${++ids}`,
            accountId: account.id,
          });
        return view(account);
      },
      update: async ({ where, data }: { where: { id: string }; data: Row }) => {
        const account = accounts.find((a) => a.id === where.id)!;
        Object.assign(account, data);
        return view(account);
      },
    },
    abonementDetails: {
      findUnique: async ({ where }: { where: Where }) =>
        details.find((row) => matches(row, where)) ?? null,
      update: async ({ where, data }: { where: Where; data: Row }) =>
        Object.assign(
          details.find((row) => matches(row, where))!,
          data,
        ),
    },
    abonementCounter: {
      findMany: async ({ where }: { where: Where }) =>
        counters
          .filter((row) => matches(row, where))
          .sort((a, b) => (a.sortOrder as number) - (b.sortOrder as number))
          .map((row) => ({
            id: row.id,
            balance: row.balance,
            visitPrice: row.visitPrice,
          })),
      update: async ({ where, data }: { where: { id: string }; data: Row }) =>
        Object.assign(
          counters.find((row) => row.id === where.id)!,
          data,
        ),
    },
    abonementFreeze: {
      findMany: async ({ where }: { where: Where }) =>
        freezes.filter((row) => matches(row, where)),
      findFirst: async ({ where }: { where: Where }) =>
        freezes.find((row) => matches(row, where)) ?? null,
      create: async ({ data }: { data: Row }) => {
        const freeze = { ...data, id: `frz-${++ids}` };
        freezes.push(freeze);
        return freeze;
      },
      update: async ({ where, data }: { where: { id: string }; data: Row }) =>
        Object.assign(
          freezes.find((row) => row.id === where.id)!,
          data,
        ),
    },
    loyaltyEntry: {
      findFirst: async ({ where }: { where: Where }) =>
        sorted(where)[0] ?? null,
      findMany: async ({ where }: { where: Where }) => sorted(where),
      createMany: async ({ data }: { data: Row[] }) => {
        for (const row of data)
          entries.push({
            ...(row as unknown as LoyaltyEntry),
            id: `e-${++ids}`,
          });
        return { count: data.length };
      },
      aggregate: async ({ where }: { where: Where }) => {
        const rows = sorted(where);
        return {
          _sum: {
            amount: rows.reduce((sum, entry) => sum.plus(entry.amount), d(0)),
            value: rows.reduce(
              (sum, entry) => sum.plus(entry.value ?? 0),
              d(0),
            ),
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
  return { tx, accounts, details, counters, entries };
}

function terms(
  overrides: Partial<AbonementSaleTerms> = {},
): AbonementSaleTerms {
  return {
    templateId: 'tpl',
    name: 'Массаж ×3',
    price: d(100),
    counterMode: AbonementCounterMode.SHARED,
    validityValue: 30,
    validityUnit: ValidityUnit.DAY,
    startMode: AbonementStartMode.ON_SALE,
    startWithinDays: null,
    freezeMaxTimes: 1,
    freezeMaxDays: 10,
    counters: [
      {
        templateLineId: 'line',
        title: 'Массаж ×3',
        visits: 3,
        visitPrice: d('33.33'),
      },
    ],
    ...overrides,
  };
}

function setup() {
  const db = fakeDb();
  const counters = {
    next: vi.fn(async () => 31),
  } as unknown as BrandCounterService;
  const journalService = new LoyaltyJournalService(testDb(db));
  const abonements = new AbonementLedgerService(
    counters,
    journalService,
    testDb(db),
  );
  const events = new RecordingPublisher();
  const facade = new LoyaltyLedgerFacade(
    journalService,
    events.publisher,
    new CertificateLedgerService(counters, journalService, testDb(db)),
    abonements,
    {} as never,
    testDb(db),
  );
  // The abonement journal: the abonement ledger and the ledger facade for type ABONEMENT.
  const ledger = {
    issueAbonement: abonements.issue.bind(abonements),
    recordVisit: abonements.recordVisit.bind(abonements),
    reverseVisit: abonements.reverseVisit.bind(abonements),
    writeOff: abonements.writeOff.bind(abonements),
    freeze: abonements.freeze.bind(abonements),
    endFreeze: abonements.endFreeze.bind(abonements),
    voidForSale: facade.voidForSale.bind(facade),
    expire: (
      accountId: string,
      meta: LoyaltyEntryMeta,
      reserved?: ReadonlyMap<string, number>,
    ) =>
      inTransaction(tx, () =>
        facade.expire(ABONEMENT, accountId, meta, reserved),
      ),
    extend: (input: ExtendAccountInput) =>
      inTransaction(tx, () => facade.extend(ABONEMENT, input)),
    voidAccount: (input: VoidLoyaltyAccountInput) =>
      inTransaction(tx, () => facade.voidAccount(ABONEMENT, input)),
    changeClient: (input: ChangeAccountClientInput) =>
      inTransaction(tx, () => facade.changeClient(ABONEMENT, input)),
  };
  const tx = db.tx as unknown as Prisma.TransactionClient;
  const issue = (saleTerms = terms()) =>
    inTransaction(tx, () =>
      ledger.issueAbonement({
        brandId: 'brand',
        clientId: 'client-1',
        terms: saleTerms,
        currency: 'BYN',
        soldLocationId: 'loc',
        timezone: 'Europe/Minsk',
        orderId: 'order',
        orderItemId: 'item',
        sellerStaffId: null,
        issuedAt: new Date('2026-03-01T09:00:00Z'),
        actor,
      }),
    );
  const visit = (
    accountId: string,
    counterId: string,
    item: string,
    at = '2026-03-05T10:00:00Z',
  ) =>
    inTransaction(tx, () =>
      ledger.recordVisit({
        accountId,
        counterId,
        visitPrice: d('33.33'),
        bookingId: `b-${item}`,
        bookingItemId: item,
        locationId: 'loc',
        occurredAt: new Date(at),
        actor,
      }),
    );
  const journal = (accountId: string) =>
    db.entries
      .filter((entry) => entry.accountId === accountId)
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
      .map((entry) => [
        entry.kind,
        entry.amount.toNumber(),
        entry.value?.toFixed(2) ?? null,
      ]);
  return { db, tx, ledger, issue, visit, journal, events };
}

describe('loyalty ledger: abonements', () => {
  it('ON_SALE: ISSUE, CLIENT_LINKED and START on the sale day, the term from it', async () => {
    const s = setup();
    const account = await s.issue();
    expect(account.serialNumber).toBe(31);
    expect(account.clientId).toBe('client-1');
    expect(account.balance.toNumber()).toBe(3);
    expect(account.validUntil?.toISOString()).toBe('2026-03-30T00:00:00.000Z');
    expect(s.journal(account.id)).toEqual([
      [K.ISSUE, 3, '100.00'],
      [K.CLIENT_LINKED, 0, '0.00'],
      [K.START, 0, '0.00'],
    ]);
    expect(s.db.details[0].validFrom).toEqual(new Date('2026-03-01T00:00:00Z'));
  });

  it('ON_FIRST_VISIT: no term until the first visit, which starts it on the visit day', async () => {
    const s = setup();
    const account = await s.issue(
      terms({
        startMode: AbonementStartMode.ON_FIRST_VISIT,
        startWithinDays: 30,
      }),
    );
    expect(account.validUntil).toBeNull();
    expect(s.db.details[0].startDeadline).toEqual(
      new Date('2026-03-30T00:00:00Z'),
    );
    const counterId = s.db.counters[0].id as string;
    const result = await s.visit(
      account.id,
      counterId,
      'i1',
      '2026-03-10T10:00:00Z',
    );
    expect(result.started).toBe(true);
    expect(result.account.validUntil?.toISOString()).toBe(
      '2026-04-08T00:00:00.000Z',
    );
    expect(s.journal(account.id).slice(-2)).toEqual([
      [K.START, 0, '0.00'],
      [K.VISIT, -1, '-33.33'],
    ]);
  });

  it('visits close the money to the kopeck; a reversal returns exactly what the visit took', async () => {
    const s = setup();
    const account = await s.issue();
    const counterId = s.db.counters[0].id as string;
    await s.visit(account.id, counterId, 'i1');
    await s.visit(account.id, counterId, 'i2');
    const last = await s.visit(account.id, counterId, 'i3');
    expect(last.account.status).toBe(USED);
    expect(s.journal(account.id).slice(-1)).toEqual([[K.VISIT, -1, '-33.34']]);
    const back = await inTransaction(s.tx, () =>
      s.ledger.reverseVisit({
        accountId: account.id,
        bookingId: 'b-i3',
        bookingItemId: 'i3',
        locationId: 'loc',
        occurredAt: new Date('2026-03-06T10:00:00Z'),
        actor,
      }),
    );
    expect(back.changed).toBe(true);
    expect(back.account.status).toBe(ACTIVE);
    expect(s.journal(account.id).slice(-1)).toEqual([
      [K.VISIT_REVERSAL, 1, '33.34'],
    ]);
    expect(s.db.counters[0].balance).toBe(1);
    const again = await inTransaction(s.tx, () =>
      s.ledger.reverseVisit({
        accountId: account.id,
        bookingId: 'b-i3',
        bookingItemId: 'i3',
        locationId: 'loc',
        occurredAt: new Date('2026-03-06T10:00:00Z'),
        actor,
      }),
    );
    expect(again.changed).toBe(false);
  });

  it('write-off respects visits held by bookings', async () => {
    const s = setup();
    const account = await s.issue();
    const input = {
      accountId: account.id,
      counterId: null,
      visits: 2,
      reserved: 2,
      reason: 'Забыли отметить',
      locationId: 'loc',
      occurredAt: new Date('2026-03-05T10:00:00Z'),
      idempotencyKey: 'key-1',
      actor,
    };
    await expect(
      inTransaction(s.tx, () => s.ledger.writeOff(input)),
    ).rejects.toMatchObject({
      errorCode: 'ABONEMENT_NOT_ENOUGH_VISITS',
      payload: { free: 1 },
    });
    const done = await inTransaction(s.tx, () =>
      s.ledger.writeOff({ ...input, reserved: 0 }),
    );
    expect(done.balance.toNumber()).toBe(1);
    expect(s.journal(account.id).slice(-1)).toEqual([
      [K.WRITE_OFF, -2, '-66.66'],
    ]);
    // The line keeps the key of the request: a retry finds it.
    expect(s.db.entries.at(-1)?.idempotencyKey).toBe('key-1');
  });

  it('expiry keeps the reserve, the extension returns what burnt', async () => {
    const s = setup();
    const account = await s.issue();
    const counterId = s.db.counters[0].id as string;
    const meta = { occurredAt: new Date('2026-03-31T00:00:00Z'), actor };
    const held = await s.ledger.expire(
      account.id,
      meta,
      new Map([[counterId, 1]]),
    );
    expect(held.account.status).toBe(ACTIVE);
    expect(s.journal(account.id).slice(-1)).toEqual([[K.EXPIRE, -2, '-66.66']]);
    const rest = await s.ledger.expire(account.id, meta);
    expect(rest.account.status).toBe(EXPIRED);
    expect(s.journal(account.id).slice(-1)).toEqual([[K.EXPIRE, -1, '-33.34']]);
    const extended = await s.ledger.extend({
      accountId: account.id,
      validUntil: '2026-05-01',
      reason: 'Болел',
      occurredAt: new Date('2026-04-02T10:00:00Z'),
      actor,
    });
    expect(extended.status).toBe(ACTIVE);
    expect(extended.balance.toNumber()).toBe(3);
    expect(s.journal(account.id).slice(-1)).toEqual([[K.EXTEND, 3, '100.00']]);
  });

  it('«Вернуть»: VOID of the visits and the money left with the refund', async () => {
    const s = setup();
    const account = await s.issue();
    await s.visit(account.id, s.db.counters[0].id as string, 'i1');
    const result = await s.ledger.voidAccount({
      accountId: account.id,
      reason: 'Переехала',
      occurredAt: new Date('2026-03-10T10:00:00Z'),
      refundAmount: d(50),
      locationId: 'loc',
      actor,
    });
    expect(result.account.status).toBe(VOIDED);
    const last = s.db.entries.at(-1)!;
    expect([last.kind, last.amount.toNumber(), last.value?.toFixed(2)]).toEqual(
      [K.VOID, -2, '-66.67'],
    );
    expect(last.refundAmount?.toFixed(2)).toBe('50.00');
  });

  it('a sale void voids an untouched abonement and publishes loyalty.abonement-voided', async () => {
    const s = setup();
    const account = await s.issue();

    const voided = await inTransaction(s.tx, () =>
      s.ledger.voidForSale({
        orderId: 'order',
        reason: 'Ошибка',
        occurredAt: new Date('2026-03-02T10:00:00Z'),
        actor,
      }),
    );

    expect(voided.map((row) => row.status)).toEqual([VOIDED]);
    const event = s.events.expectPublished(AbonementVoided, {
      accountId: account.id,
      orderId: 'order',
    });
    expect(event.tx).toBe(s.tx);
    expect(event.input).toMatchObject({
      locationId: 'loc',
      subject: { type: 'LOYALTY_ACCOUNT', id: account.id },
    });
  });

  it('a sale void refuses a used abonement', async () => {
    const s = setup();
    const account = await s.issue();
    await s.visit(account.id, s.db.counters[0].id as string, 'i1');
    await expect(
      inTransaction(s.tx, () =>
        s.ledger.voidForSale({
          orderId: 'order',
          reason: 'Ошибка',
          occurredAt: new Date(),
          actor,
        }),
      ),
    ).rejects.toMatchObject({
      errorCode: 'ABONEMENT_ALREADY_USED',
      payload: { accountIds: [account.id] },
    });
  });

  it('a freeze moves the last day, its early end moves it back', async () => {
    const s = setup();
    const account = await s.issue();
    const frozen = await inTransaction(s.tx, () =>
      s.ledger.freeze({
        accountId: account.id,
        startDate: '2026-03-10',
        endDate: '2026-03-16',
        reason: null,
        occurredAt: new Date('2026-03-05T10:00:00Z'),
        actor,
      }),
    );
    expect(frozen.account.validUntil?.toISOString()).toBe(
      '2026-04-06T00:00:00.000Z',
    );
    const ended = await inTransaction(s.tx, () =>
      s.ledger.endFreeze({
        accountId: account.id,
        freezeId: frozen.freeze.id,
        endDate: '2026-03-12',
        occurredAt: new Date('2026-03-12T10:00:00Z'),
        actor,
      }),
    );
    expect(ended.freeze.days).toBe(3);
    expect(ended.account.validUntil?.toISOString()).toBe(
      '2026-04-02T00:00:00.000Z',
    );
    expect(s.journal(account.id).slice(-2)).toEqual([
      [K.FREEZE, 0, '0.00'],
      [K.FREEZE, 0, '0.00'],
    ]);
  });

  it('a transfer goes only to a client and only while ACTIVE', async () => {
    const s = setup();
    const account = await s.issue();
    const moved = await s.ledger.changeClient({
      accountId: account.id,
      clientId: 'client-2',
      reason: 'Подарила',
      occurredAt: new Date(),
      actor,
    });
    expect(moved.account.clientId).toBe('client-2');
    await expect(
      s.ledger.changeClient({
        accountId: account.id,
        clientId: null,
        reason: null,
        occurredAt: new Date(),
        actor,
      }),
    ).rejects.toMatchObject({ errorCode: 'VALIDATION_ERROR' });
  });
});
