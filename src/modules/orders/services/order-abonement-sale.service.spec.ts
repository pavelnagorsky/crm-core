import { AuditActorRole } from '../../audit/enums/audit-actor-role.enum.js';
import { OrderItemStatus, OrderItemType, Prisma } from '@prisma/client';
import { AbonementCounterMode } from '../../loyalty/enums/abonement-counter-mode.enum.js';
import { AbonementStartMode } from '../../loyalty/enums/abonement-start-mode.enum.js';
import { ValidityUnit } from '../../loyalty/enums/validity-unit.enum.js';
import { AbonementSaleTerms } from '../../loyalty/interfaces/abonement-sale-terms.interface.js';
import { OrderAbonementSaleService } from './order-abonement-sale.service.js';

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
  const earnings = { recordForLoyaltySale: vi.fn().mockResolvedValue(null) };
  const service = new OrderAbonementSaleService(
    loyalty as never,
    staff as never,
    earnings as never,
  );
  return { service, loyalty, staff, earnings };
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

describe('OrderAbonementSaleService', () => {
  describe('assertClient', () => {
    it('requires the sale client: the abonement is personal', () => {
      const { service } = setup();
      expect(() =>
        service.assertClient([{ templateId: 'tpl-1' }], null),
      ).toThrow(
        expect.objectContaining({ errorCode: 'ABONEMENT_REQUIRES_CLIENT' }),
      );
    });

    it('accepts a sale with a client and a sale without abonements', () => {
      const { service } = setup();
      expect(() =>
        service.assertClient([{ templateId: 'tpl-1' }], 'c'),
      ).not.toThrow();
      expect(() => service.assertClient([], null)).not.toThrow();
      expect(() => service.assertClient(undefined, null)).not.toThrow();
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
      const lines = await service.resolve(
        'loc-1',
        [
          { templateId: 'tpl-1', sellerStaffId: 's-1' },
          { templateId: 'tpl-1' },
        ],
        tx,
      );
      expect(loyalty.resolveAbonementTemplateForSale).toHaveBeenCalledWith(
        'loc-1',
        'tpl-1',
        tx,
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
        const { service, loyalty, earnings } = setup();
        const line = {
          terms: terms(mode),
          sellerStaffId: null,
          sellerName: null,
        };
        await service.issue(
          tx,
          sale([abonementItem('item-1')]),
          location,
          [line],
          actor,
        );
        expect(loyalty.issueAbonement).toHaveBeenCalledTimes(1);
        expect(loyalty.issueAbonement).toHaveBeenCalledWith(tx, {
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
        expect(earnings.recordForLoyaltySale).not.toHaveBeenCalled();
      },
    );

    it('pays the seller the loyalty sale commission on the line price', async () => {
      const { service, earnings } = setup();
      await service.issue(
        tx,
        sale([abonementItem('item-1', 's-1')]),
        location,
        [
          {
            terms: terms(AbonementStartMode.ON_SALE),
            sellerStaffId: 's-1',
            sellerName: 'Анна',
          },
        ],
        actor,
      );
      expect(earnings.recordForLoyaltySale).toHaveBeenCalledWith(
        {
          locationId: 'loc-1',
          orderId: 'order-1',
          orderItemId: 'item-1',
          sellerStaffId: 's-1',
          price: d('400.00'),
          currency: 'BYN',
          occurredAt: new Date('2026-12-04T10:00:00Z'),
          description: 'Массаж спины ×10',
        },
        tx,
      );
    });

    it('matches equal lines to equal items one by one', async () => {
      const { service, loyalty } = setup();
      const line = {
        terms: terms(AbonementStartMode.ON_SALE),
        sellerStaffId: null,
        sellerName: null,
      };
      await service.issue(
        tx,
        sale([abonementItem('item-1'), abonementItem('item-2')]),
        location,
        [line, line],
        actor,
      );
      expect(
        loyalty.issueAbonement.mock.calls.map(([, input]) => input.orderItemId),
      ).toEqual(['item-1', 'item-2']);
    });

    it('does nothing for a sale without abonement lines', async () => {
      const { service, loyalty } = setup();
      await service.issue(
        tx,
        sale([{ id: 'p', type: OrderItemType.PRODUCT }], null),
        location,
        [],
        actor,
      );
      expect(loyalty.issueAbonement).not.toHaveBeenCalled();
    });

    it('rejects an abonement line without terms', async () => {
      const { service } = setup();
      await expect(
        service.issue(tx, sale([abonementItem('item-1')]), location, [], actor),
      ).rejects.toThrow('No abonement terms');
    });
  });
});
