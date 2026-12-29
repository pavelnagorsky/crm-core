import { AuditActorRole } from '../../audit/enums/audit-actor-role.enum.js';
import { OrderItemStatus, OrderItemType, Prisma } from '@prisma/client';
import { inTransaction } from '../../../shared/database/transactions/testing/test-database.js';
import { AbonementCounterMode } from '../../loyalty/enums/abonement-counter-mode.enum.js';
import { AbonementStartMode } from '../../loyalty/enums/abonement-start-mode.enum.js';
import { ValidityUnit } from '../../loyalty/enums/validity-unit.enum.js';
import { AbonementSaleTerms } from '../../loyalty/interfaces/abonement-sale-terms.interface.js';
import { OrderFixedPriceSales } from './order-fixed-price-sales.service.js';

const d = (value: string) => new Prisma.Decimal(value);
const tx = {} as Prisma.TransactionClient;
const actor = { id: 'user-1', name: 'Admin', role: AuditActorRole.STAFF };
const location = { id: 'loc-1', brandId: 'brand-1', timezone: 'Europe/Minsk' };

function terms(
  startMode: AbonementStartMode,
  overrides: Partial<AbonementSaleTerms> = {},
): AbonementSaleTerms {
  return {
    templateId: 'tpl-1',
    name: 'Массаж спины ×10',
    price: d('400.00'),
    counterMode: AbonementCounterMode.SHARED,
    validityValue: 3,
    validityUnit: ValidityUnit.MONTH,
    startMode,
    startWithinDays:
      startMode === AbonementStartMode.ON_FIRST_VISIT ? 30 : null,
    freezeMaxTimes: 0,
    freezeMaxDays: 0,
    counters: [],
    ...overrides,
  };
}

function setup() {
  const loyalty = {
    resolveAbonementTemplateForSale: vi.fn(),
    issueAbonement: vi.fn().mockResolvedValue({ id: 'acc-1' }),
  };
  const staff = { resolveForProductSale: vi.fn().mockResolvedValue([]) };
  const sales = new OrderFixedPriceSales(staff as never, loyalty as never);
  return { sales, service: sales.abonements, loyalty, staff };
}

function sale(
  items: Array<Record<string, unknown>>,
  clientId: string | null = 'client-1',
) {
  return {
    id: 'order-1',
    clientId,
    currency: 'BYN',
    occurredAt: new Date('2026-12-04T10:00:00Z'),
    items,
  } as never;
}

function abonementItem(id: string, sellerStaffId: string | null = null) {
  return {
    id,
    type: OrderItemType.ABONEMENT,
    catalogItemId: 'tpl-1',
    title: 'Массаж спины ×10',
    lineTotal: d('400.00'),
    sellerStaffId,
  };
}

describe('FixedPriceLineSale of abonements', () => {
  describe('assertAbonementClient', () => {
    it('requires the sale client: the abonement is personal', () => {
      const { sales } = setup();
      expect(() =>
        sales.assertAbonementClient([{ templateId: 'tpl-1' }], null),
      ).toThrow(
        expect.objectContaining({ errorCode: 'ABONEMENT_REQUIRES_CLIENT' }),
      );
    });

    it('accepts a sale with a client and a sale without abonements', () => {
      const { sales } = setup();
      expect(() =>
        sales.assertAbonementClient([{ templateId: 'tpl-1' }], 'c'),
      ).not.toThrow();
      expect(() => sales.assertAbonementClient([], null)).not.toThrow();
      expect(() => sales.assertAbonementClient(undefined, null)).not.toThrow();
    });
  });

  describe('resolve', () => {
    it('resolves nothing without lines', async () => {
      const { service, loyalty, staff } = setup();
      await expect(service.resolve('loc-1', [])).resolves.toEqual([]);
      expect(staff.resolveForProductSale).not.toHaveBeenCalled();
      expect(loyalty.resolveAbonementTemplateForSale).not.toHaveBeenCalled();
    });

    it('resolves every line against its template and seller', async () => {
      const { service, loyalty, staff } = setup();
      staff.resolveForProductSale.mockResolvedValue([
        { id: 's-1', name: 'Анна' },
      ]);
      loyalty.resolveAbonementTemplateForSale.mockResolvedValue(
        terms(AbonementStartMode.ON_SALE),
      );
      const lines = await inTransaction(tx, () =>
        service.resolve('loc-1', [
          { templateId: 'tpl-1', sellerStaffId: 's-1' },
          { templateId: 'tpl-1' },
        ]),
      );
      expect(loyalty.resolveAbonementTemplateForSale).toHaveBeenCalledWith(
        'loc-1',
        'tpl-1',
      );
      expect(lines.map((line) => line.sellerName)).toEqual(['Анна', null]);
      expect(service.total(lines).toFixed(2)).toBe('800.00');
    });

    it('passes the template error on: off sale is 409 ABONEMENT_TEMPLATE_NOT_ON_SALE', async () => {
      const { service, loyalty } = setup();
      const error = Object.assign(new Error('off sale'), {
        errorCode: 'ABONEMENT_TEMPLATE_NOT_ON_SALE',
      });
      loyalty.resolveAbonementTemplateForSale.mockRejectedValue(error);
      await expect(
        service.resolve('loc-1', [{ templateId: 'tpl-1' }]),
      ).rejects.toBe(error);
    });

    it('rejects a seller who cannot sell at the location', async () => {
      const { service, staff } = setup();
      staff.resolveForProductSale.mockResolvedValue([]);
      await expect(
        service.resolve('loc-1', [
          { templateId: 'tpl-1', sellerStaffId: 's-9' },
        ]),
      ).rejects.toMatchObject({ errorCode: 'ORDER_SELLER_INVALID' });
    });
  });

  describe('orderItems', () => {
    it('builds confirmed lines at the template price without discounts', () => {
      const { service } = setup();
      const at = new Date('2026-12-04T10:00:00Z');
      const [item] = service.orderItems(
        'location-1',
        [
          {
            terms: terms(AbonementStartMode.ON_SALE),
            sellerStaffId: 's-1',
            sellerName: 'Анна',
          },
        ],
        at,
      );
      expect(item).toMatchObject({
        type: OrderItemType.ABONEMENT,
        status: OrderItemStatus.CONFIRMED,
        catalogItemId: 'tpl-1',
        quantity: 1,
        customUnitPrice: null,
        discountTotal: 0,
        sellerStaffId: 's-1',
        confirmedAt: at,
        occurredAt: at,
      });
      for (const key of [
        'baseUnitPrice',
        'listUnitPrice',
        'unitPrice',
        'lineSubtotal',
        'lineTotal',
      ] as const)
        expect(String(item[key])).toBe('400');
    });
  });

  describe('issue', () => {
    it.each([AbonementStartMode.ON_SALE, AbonementStartMode.ON_FIRST_VISIT])(
      'issues the abonement of the sale client in the sale transaction, start mode %s',
      async (mode) => {
        const { service, loyalty } = setup();
        const line = {
          terms: terms(mode),
          sellerStaffId: null,
          sellerName: null,
        };
        await inTransaction(tx, () =>
          service.issue(
            sale([abonementItem('item-1')]),
            location,
            [line],
            actor,
          ),
        );
        expect(loyalty.issueAbonement).toHaveBeenCalledTimes(1);
        expect(loyalty.issueAbonement).toHaveBeenCalledWith({
          brandId: 'brand-1',
          clientId: 'client-1',
          terms: line.terms,
          currency: 'BYN',
          soldLocationId: 'loc-1',
          timezone: 'Europe/Minsk',
          orderId: 'order-1',
          orderItemId: 'item-1',
          sellerStaffId: null,
          issuedAt: new Date('2026-12-04T10:00:00Z'),
          actor,
        });
      },
    );

    it('matches equal lines to equal items one by one', async () => {
      const { service, loyalty } = setup();
      const line = {
        terms: terms(AbonementStartMode.ON_SALE),
        sellerStaffId: null,
        sellerName: null,
      };
      await inTransaction(tx, () =>
        service.issue(
          sale([abonementItem('item-1'), abonementItem('item-2')]),
          location,
          [line, line],
          actor,
        ),
      );
      expect(
        loyalty.issueAbonement.mock.calls.map(([input]) => input.orderItemId),
      ).toEqual(['item-1', 'item-2']);
    });

    it('does nothing for a sale without abonement lines', async () => {
      const { service, loyalty } = setup();
      await inTransaction(tx, () =>
        service.issue(
          sale([{ id: 'p', type: OrderItemType.PRODUCT }], null),
          location,
          [],
          actor,
        ),
      );
      expect(loyalty.issueAbonement).not.toHaveBeenCalled();
    });

    it('rejects an abonement line without terms', async () => {
      const { service } = setup();
      await expect(
        inTransaction(tx, () =>
          service.issue(sale([abonementItem('item-1')]), location, [], actor),
        ),
      ).rejects.toThrow('No ABONEMENT terms');
    });
  });
});
