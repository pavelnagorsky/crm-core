import { PrismaPg } from '@prisma/adapter-pg';
import {
  LoyaltyAccountType,
  OrderItemType,
  Prisma,
  PrismaClient,
} from '@prisma/client';

/**
 * The sale columns of LoyaltyAccount against a real PostgreSQL (migration
 * 20261205170000_loyalty_account_neutral): they are nullable, and the CHECK
 * `LoyaltyAccount_sale_check` requires all of them for a certificate and an abonement. Needs a
 * migrated database in TEST_DATABASE_URL; everything runs in one transaction that is rolled
 * back, and every insert that must fail runs behind a savepoint.
 */
const url = process.env.TEST_DATABASE_URL;

/** Thrown to roll the seeded transaction back. */
const ROLLBACK = new Error('rollback');

const CHECK = 'LoyaltyAccount_sale_check';

const SALE_COLUMNS = [
  'name',
  'initialAmount',
  'timezone',
  'soldLocationId',
  'orderId',
  'orderItemId',
  'issuedAt',
] as const;
type SaleColumn = (typeof SALE_COLUMNS)[number];

describe.skipIf(!url)('LoyaltyAccount sale check on PostgreSQL', () => {
  const db = new PrismaClient({
    adapter: new PrismaPg({ connectionString: url }),
  });

  afterAll(() => db.$disconnect());

  async function inRolledBackTransaction(
    run: (tx: Prisma.TransactionClient) => Promise<void>,
  ): Promise<void> {
    await db
      .$transaction(
        async (tx) => {
          await run(tx);
          throw ROLLBACK;
        },
        { timeout: 30_000 },
      )
      .catch((error: unknown) => {
        if (error !== ROLLBACK) throw error;
      });
  }

  /** Everything an account of the sale needs, and a way to insert one with chosen columns. */
  async function world(tx: Prisma.TransactionClient) {
    const brand = await tx.brand.create({ data: { name: 'loyalty-account-neutral e2e' } });
    const location = await tx.location.create({
      data: {
        brandId: brand.id,
        name: 'Центр',
        countryCode: 'BY',
        currency: 'BYN',
        timezone: 'Europe/Minsk',
      },
    });
    const client = await tx.client.create({
      data: { brandId: brand.id, firstName: 'Maria', lastName: 'Test', phone: '+375290000006' },
    });

    let serial = 0;
    /** Inserts an account of the type with every sale column except the given ones. */
    const insert = async (type: LoyaltyAccountType, without: SaleColumn[] = []) => {
      serial += 1;
      const order = await tx.order.create({
        data: {
          number: Math.floor(Math.random() * 1000000000) + 1,
          locationId: location.id,
          clientId: client.id,
          currency: 'BYN',
          occurredAt: new Date('2026-12-01T10:00:00.000Z'),
          createdByName: 'e2e',
          items: {
            create: {
              locationId: location.id,
              type:
                type === LoyaltyAccountType.CERTIFICATE
                  ? OrderItemType.CERTIFICATE
                  : OrderItemType.ABONEMENT,
              title: 'Sale',
              quantity: 1,
              baseUnitPrice: 100,
              listUnitPrice: 100,
              unitPrice: 100,
              lineSubtotal: 100,
              lineTotal: 100,
            },
          },
        },
        include: { items: true },
      });
      const sale: Record<SaleColumn, unknown> = {
        name: 'Sale',
        initialAmount: 100,
        timezone: 'Europe/Minsk',
        soldLocationId: location.id,
        orderId: order.id,
        orderItemId: order.items[0].id,
        issuedAt: new Date('2026-12-01T10:00:00.000Z'),
      };
      for (const column of without) sale[column] = null;
      // The other CHECKs of each type are met, so only the sale check can fail.
      const own =
        type === LoyaltyAccountType.CERTIFICATE
          ? {
              code: `N${String(serial).padStart(6, '0')}`,
              publicToken: `N${String(serial).padStart(15, '0')}`,
              terms: 'Terms',
              forServices: true,
              forProducts: true,
              allLocations: true,
            }
          : {};
      return tx.loyaltyAccount.create({
        data: {
          brandId: brand.id,
          type,
          clientId: client.id,
          serialNumber: serial,
          balance: 0,
          currency: 'BYN',
          validUntil: new Date('2031-01-01T00:00:00.000Z'),
          ...own,
          ...sale,
        } as Prisma.LoyaltyAccountUncheckedCreateInput,
      });
    };

    /** Runs the insert behind a savepoint and returns its error, if any. */
    const attempt = async (run: () => Promise<unknown>): Promise<unknown> => {
      await tx.$executeRawUnsafe('SAVEPOINT neutral_attempt');
      try {
        await run();
        await tx.$executeRawUnsafe('RELEASE SAVEPOINT neutral_attempt');
        return null;
      } catch (error) {
        await tx.$executeRawUnsafe('ROLLBACK TO SAVEPOINT neutral_attempt');
        return error;
      }
    };

    return { insert, attempt };
  }

  const errorText = (error: unknown) =>
    error instanceof Error ? `${error.message} ${JSON.stringify(error)}` : String(error);

  it.each([LoyaltyAccountType.CERTIFICATE, LoyaltyAccountType.ABONEMENT])(
    '%s with every sale column is inserted',
    async (type) => {
      await inRolledBackTransaction(async (tx) => {
        const w = await world(tx);
        expect(await w.attempt(() => w.insert(type))).toBeNull();
      });
    },
  );

  it.each(
    [LoyaltyAccountType.CERTIFICATE, LoyaltyAccountType.ABONEMENT].flatMap((type) =>
      SALE_COLUMNS.map((column) => ({ type, column })),
    ),
  )('$type without $column fails the sale check', async ({ type, column }) => {
    await inRolledBackTransaction(async (tx) => {
      const w = await world(tx);
      const error = await w.attempt(() => w.insert(type, [column]));
      expect(error).not.toBeNull();
      expect(errorText(error)).toContain(CHECK);
      // The failure left the transaction usable: the same account with every column goes in.
      expect(await w.attempt(() => w.insert(type))).toBeNull();
    });
  });

  it('the constraint allows a NULL sale column only outside certificates and abonements', async () => {
    await inRolledBackTransaction(async (tx) => {
      const [row] = await tx.$queryRaw<Array<{ definition: string }>>`
        SELECT pg_get_constraintdef(c.oid) AS definition
        FROM pg_constraint c
        WHERE c.conrelid = '"LoyaltyAccount"'::regclass
          AND c.conname = ${CHECK}
          AND c.contype = 'c'`;
      expect(row).toBeDefined();
      // PostgreSQL prints a lowercase column name without quotes.
      for (const column of SALE_COLUMNS)
        expect(row.definition).toMatch(new RegExp(`"?${column}"? IS NOT NULL`));
      // The first branch lets every other type through: type <> ALL (certificate, abonement).
      expect(row.definition).toContain('type <> ALL (ARRAY[');
      expect(row.definition).toContain('CERTIFICATE');
      expect(row.definition).toContain('ABONEMENT');

      // The columns are nullable in the table itself.
      const columns = await tx.$queryRaw<Array<{ column_name: string; is_nullable: string }>>`
        SELECT column_name, is_nullable
        FROM information_schema.columns
        WHERE table_name = 'LoyaltyAccount' AND column_name IN (${Prisma.join([...SALE_COLUMNS])})`;
      expect(columns).toHaveLength(SALE_COLUMNS.length);
      for (const column of columns) expect(column.is_nullable).toBe('YES');
    });
  });
});
