import {
  InventoryDocumentStatus,
  InventoryDocumentType,
  InventoryMovementSourceType,
  InventoryMovementType,
  Prisma,
  ProductUnit,
} from '@prisma/client';
import ExcelJS from 'exceljs';
import { OrderDirection } from '../../../../shared/enums/order-direction.enum.js';
import { ExportService } from '../../../../shared/export/export.service.js';
import {
  fixturePages,
  readExportTable,
} from '../../../../shared/export/testing/read-export-table.js';
import { LocaleService } from '../../../../shared/i18n/locale.service.js';
import { XlsxUtils } from '../../../../shared/xlsx/xlsx.utils.js';
import { ProductPurpose } from '../../../products/enums/product-purpose.enum.js';
import { InventoryMovementOrderBy } from '../../enums/inventory-movement-order-by.enum.js';
import { InventorySearchOrderBy } from '../../enums/inventory-search-order-by.enum.js';
import { InventoryBalanceView } from '../../interfaces/inventory-balance-view.interface.js';
import { InventoryMovementView } from '../../interfaces/inventory-movement-view.interface.js';
import { InventoryFacade } from '../../inventory.facade.js';
import { InventoryExportService } from './inventory-export.service.js';

function balance(
  overrides: Partial<InventoryBalanceView> = {},
): InventoryBalanceView {
  return {
    productLocationId: 'product-location-1',
    productId: 'product-1',
    name: 'Шампунь',
    sku: 'SKU-1',
    barcode: '4600000000001',
    unit: ProductUnit.PIECE,
    quantityOnHand: new Prisma.Decimal(5),
    averageUnitCost: new Prisma.Decimal(3),
    stockValue: new Prisma.Decimal(15),
    reorderLevel: new Prisma.Decimal(2),
    lowStock: false,
    outOfStock: false,
    updatedAt: new Date('2026-10-01T10:00:00.000Z'),
    isForSale: true,
    isForInternalUse: false,
    soldLast30Days: new Prisma.Decimal(6),
    writtenOffLast30Days: new Prisma.Decimal(0),
    daysLeft: 25,
    ...overrides,
  };
}

const receipt = {
  id: 'document-1',
  number: 17,
  type: InventoryDocumentType.RECEIPT,
  status: InventoryDocumentStatus.POSTED,
  reference: null,
  supplierName: 'ООО «Лоринг»',
  reason: null,
};

function movement(
  overrides: Partial<InventoryMovementView> = {},
): InventoryMovementView {
  return {
    document: receipt,
    order: null,
    counterpartLocationName: null,
    id: 'movement-1',
    locationId: 'location-1',
    productLocationId: 'product-location-1',
    documentId: 'document-1',
    documentItemId: 'document-item-1',
    orderId: null,
    orderItemId: null,
    orderReturnItemId: null,
    sourceType: InventoryMovementSourceType.INVENTORY_DOCUMENT,
    sourceId: 'document-1',
    sourceLocationId: 'location-1',
    type: InventoryMovementType.RECEIPT,
    productId: 'product-1',
    productName: 'Shampoo',
    productSku: 'SKU-1',
    quantityDelta: new Prisma.Decimal(5),
    quantityBefore: new Prisma.Decimal(0),
    quantityAfter: new Prisma.Decimal(5),
    stockValueBefore: new Prisma.Decimal(0),
    stockValueAfter: new Prisma.Decimal(15),
    sequence: 1n,
    averageUnitCostBefore: new Prisma.Decimal(0),
    averageUnitCostAfter: new Prisma.Decimal(3),
    unitCost: new Prisma.Decimal(3),
    totalCost: new Prisma.Decimal(15),
    occurredAt: new Date('2026-11-11T21:30:00.000Z'),
    idempotencyKey: 'document-1:post:document-item-1',
    reversedMovementId: null,
    createdAt: new Date('2026-10-02T09:31:00.000Z'),
    ...overrides,
  };
}

/** Pages over balances keyed by product location, as the stock view walks them. */
function balancePages(items: InventoryBalanceView[]) {
  const pages = fixturePages(
    items.map((item) => ({ ...item, id: item.productLocationId })),
  );
  return async (
    _: string,
    __: unknown,
    after: InventoryBalanceView | null,
    take: number,
  ) =>
    pages(after && { ...after, id: after.productLocationId }, take).map(
      ({ id: _id, ...item }) => item,
    );
}

const balances = [
  balance(),
  balance({
    productLocationId: 'product-location-2',
    productId: 'product-2',
    name: 'Маска',
    sku: null,
    barcode: null,
    quantityOnHand: new Prisma.Decimal(0),
    averageUnitCost: new Prisma.Decimal(4),
    stockValue: new Prisma.Decimal(0),
    reorderLevel: new Prisma.Decimal(1),
    lowStock: true,
    outOfStock: true,
    updatedAt: null,
    isForInternalUse: true,
    soldLast30Days: new Prisma.Decimal(0),
    daysLeft: 0,
  }),
  balance({
    productLocationId: 'product-location-3',
    productId: 'product-3',
    name: 'Перчатки',
    sku: 'GL-1',
    unit: ProductUnit.LITER,
    quantityOnHand: new Prisma.Decimal('2.5'),
    stockValue: new Prisma.Decimal('7.5'),
    isForSale: false,
    isForInternalUse: true,
    soldLast30Days: new Prisma.Decimal(0),
    daysLeft: null,
  }),
];

describe('InventoryExportService', () => {
  const inventory = {
    exportInventoryPage: vi.fn<InventoryFacade['exportInventoryPage']>(),
    exportMovementsPage: vi.fn<InventoryFacade['exportMovementsPage']>(),
  };
  const locations = {
    findById: vi.fn().mockResolvedValue({
      id: 'location-1',
      name: 'Main warehouse',
      currency: 'BYN',
      timezone: 'Europe/Minsk',
    }),
  };
  const locale = new LocaleService();
  locale.onModuleInit();
  const exports = new ExportService();
  exports.pageSize = 2;
  const service = new InventoryExportService(
    inventory as unknown as InventoryFacade,
    locations as never,
    locale,
    exports,
  );

  beforeEach(() => {
    inventory.exportInventoryPage.mockReset();
    inventory.exportMovementsPage.mockReset();
    locations.findById.mockClear();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('exports every balance matching the inventory filters, page by page', async () => {
    inventory.exportInventoryPage.mockImplementation(balancePages(balances));
    const dto = {
      search: 'шам',
      productIds: ['product-1', 'product-2'],
      lowStock: false,
      outOfStock: false,
      orderBy: InventorySearchOrderBy.NAME,
      orderDirection: OrderDirection.ASC,
      page: 1,
      pageSize: 10,
    };

    const file = await service.stream('location-1', dto);

    expect(locations.findById).toHaveBeenCalledWith('location-1');
    expect(file.filename).toMatch(
      /^inventory-balances-\d{4}-\d{2}-\d{2}\.xlsx$/,
    );
    expect(await readExportTable(file)).toEqual([
      ['Товар', 'Артикул', 'Штрихкод', 'Ед.', 'Остаток', 'Учётная стоимость за ед.', 'Учетная стоимость остатка', 'Валюта', 'Продано за 30 дней', 'Списано за 30 дней', 'Хватит на, дней', 'Минимальный остаток', 'Ниже минимального остатка', 'Нет в наличии', 'Обновлён', 'Назначение'],
      ['Шампунь', 'SKU-1', '4600000000001', 'штук (шт)', '5.000', '3.00', '15.00', 'BYN', '6.000', '0.000', '25', '2.000', 'Нет', 'Нет', '01.10.2026 13:00', 'Для продажи'],
      ['Маска', '', '', 'штук (шт)', '0.000', '4.00', '0.00', 'BYN', '0.000', '0.000', '0', '1.000', 'Да', 'Да', '', 'Для продажи и расходник'],
      ['Перчатки', 'GL-1', '4600000000001', 'литра (л)', '2.500', '3.00', '7.50', 'BYN', '0.000', '0.000', '', '2.000', 'Нет', 'Нет', '01.10.2026 13:00', 'Расходник'],
    ]);
    expect(inventory.exportInventoryPage.mock.calls).toEqual([
      ['location-1', dto, null, 2],
      [
        'location-1',
        dto,
        expect.objectContaining({ productLocationId: 'product-location-2' }),
        2,
      ],
    ]);
  });

  it('exports every movement matching the movement filters, page by page', async () => {
    const pages = fixturePages([
      movement(),
      movement({
        id: 'movement-2',
        documentId: null,
        documentItemId: null,
        document: null,
        order: {
          orderId: 'order-1',
          number: 412,
          bookingId: 'booking-1',
          clientName: 'Борисова Жанна',
          voided: false,
        },
        orderId: 'order-1',
        type: InventoryMovementType.SALE,
        productSku: null,
        quantityDelta: new Prisma.Decimal(-2),
        quantityBefore: new Prisma.Decimal(5),
        quantityAfter: new Prisma.Decimal(3),
        totalCost: new Prisma.Decimal(-6),
        occurredAt: new Date('2026-11-12T08:00:00.000Z'),
        createdAt: new Date('2026-11-12T08:00:00.000Z'),
      }),
      movement({
        id: 'movement-3',
        document: {
          ...receipt,
          number: 31,
          type: InventoryDocumentType.WRITE_OFF,
          reason: 'Брак',
        },
        type: InventoryMovementType.WRITE_OFF,
        quantityDelta: new Prisma.Decimal(-1),
        quantityBefore: new Prisma.Decimal(3),
        quantityAfter: new Prisma.Decimal(2),
        totalCost: new Prisma.Decimal(-3),
        occurredAt: new Date('2026-11-13T08:00:00.000Z'),
        createdAt: new Date('2026-11-13T08:00:00.000Z'),
      }),
    ]);
    inventory.exportMovementsPage.mockImplementation(
      async (_, __, ___, after, take) =>
        pages(after as InventoryMovementView | null, take),
    );
    const dto = {
      type: InventoryMovementType.RECEIPT,
      from: '2026-10-01',
      to: '2026-10-31',
      orderBy: InventoryMovementOrderBy.OCCURRED_AT,
      orderDirection: OrderDirection.ASC,
      page: 1,
      pageSize: 10,
    };

    const file = await service.streamMovements('location-1', 'product-1', dto);

    expect(file.filename).toMatch(
      /^inventory-movements-\d{4}-\d{2}-\d{2}\.xlsx$/,
    );
    expect(await readExportTable(file)).toEqual([
      ['Дата', 'Тип', 'Товар', 'Артикул', 'Кол-во', 'Учётная стоимость за ед.', 'Учетная стоимость изменения', 'Валюта', 'Остаток до', 'Остаток после', 'Документ', 'Подпись', 'ID', 'Создан'],
      ['12.11.2026 00:30', 'Приход', 'Shampoo', 'SKU-1', '5.000', '3.00', '15.00', 'BYN', '0.000', '5.000', 'Приход №17', 'ООО «Лоринг» · 3.00 BYN', 'movement-1', '02.10.2026 12:31'],
      ['12.11.2026 11:00', 'Продажа', 'Shampoo', '', '-2.000', '3.00', '-6.00', 'BYN', '5.000', '3.000', 'Продажа №412', 'Борисова Жанна · в визите', 'movement-2', '12.11.2026 11:00'],
      ['13.11.2026 11:00', 'Списание', 'Shampoo', 'SKU-1', '-1.000', '3.00', '-3.00', 'BYN', '3.000', '2.000', 'Списание №31', 'Брак', 'movement-3', '13.11.2026 11:00'],
    ]);
    expect(inventory.exportMovementsPage.mock.calls).toEqual([
      ['location-1', 'product-1', dto, null, 2],
      [
        'location-1',
        'product-1',
        dto,
        expect.objectContaining({ id: 'movement-2' }),
        2,
      ],
    ]);
  });

  it('exports an inventory statement for manual stock count, page by page', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-11T21:30:00.000Z'));
    inventory.exportInventoryPage.mockImplementation(balancePages(balances));

    const file = await service.streamInventoryStatement('location-1', {
      purpose: ProductPurpose.SALE,
    });

    expect(locations.findById).toHaveBeenCalledWith('location-1');
    expect(inventory.exportInventoryPage.mock.calls[0]).toEqual([
      'location-1',
      { purpose: ProductPurpose.SALE },
      null,
      2,
    ]);
    expect(file.filename).toBe('inventory-statement-2026-11-12.xlsx');

    const chunks: Buffer[] = [];
    for await (const chunk of file.stream) chunks.push(Buffer.from(chunk as Buffer));
    const buffer = Buffer.concat(chunks);
    const grid = await XlsxUtils.read(buffer);
    if (!grid) throw new Error('Not a workbook');
    expect(
      Array.from({ length: grid.rowCount }, (_, row) =>
        Array.from({ length: 6 }, (__, column) =>
          grid.row(row + 1).text(column + 1),
        ),
      ),
    ).toEqual([
      // The merged title reads back in every cell.
      Array(6).fill('Инвентаризационная ведомость'),
      ['Локация', 'Main warehouse', '', '', '', ''],
      ['Дата', '2026-11-12', '', '', '', ''],
      ['Назначение', 'Для продажи', '', '', '', ''],
      ['', '', '', '', '', ''],
      ['№', 'Товар', 'Артикул', 'Ед.', 'Учетный остаток', 'Факт'],
      ['1', 'Шампунь', 'SKU-1', 'штука (шт)', '5.000', ''],
      ['2', 'Маска', '', 'штука (шт)', '0.000', ''],
      ['3', 'Перчатки', 'GL-1', 'литр (л)', '2.500', ''],
      ['', '', '', '', '', ''],
      ['Ответственный от отдела автоматизации', '', '', 'Подпись', '', ''],
      ['Ответственный от склада', '', '', 'Подпись', '', ''],
    ]);


    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(
      buffer as unknown as Parameters<ExcelJS.Xlsx['load']>[0],
    );
    const worksheet = workbook.worksheets[0];
    expect(worksheet?.getCell('A1').font.bold).toBe(true);
    expect(worksheet?.model.merges).toContain('A1:F1');
    expect(worksheet?.getCell('A6').border.top?.style).toBe('thin');
    expect(worksheet?.getCell('F9').border.right?.style).toBe('thin');
    expect(worksheet?.getCell('B11').border.bottom?.style).toBe('medium');
    expect(worksheet?.getCell('F12').border.bottom?.style).toBe('medium');
  });
});
