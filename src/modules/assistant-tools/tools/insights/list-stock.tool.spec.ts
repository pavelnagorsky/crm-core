import { Prisma } from '@prisma/client';
import { InventorySearchOrderBy } from '../../../inventory/enums/inventory-search-order-by.enum.js';
import { ListStockTool } from './list-stock.tool.js';
import {
  LOC_1,
  insightsContext,
  plain,
  testLinks,
} from './testing/insights-context.js';

const d = (value: number) => new Prisma.Decimal(value);

function item(name: string, onHand: number, overrides: object = {}) {
  return {
    productId: `p-${name}`,
    name,
    unit: 'ML',
    quantityOnHand: d(onHand),
    reorderLevel: d(0),
    outOfStock: onHand <= 0,
    lowStock: false,
    daysLeft: null,
    ...overrides,
  };
}

function setup(
  items = [
    item('Шампунь', 4200, { reorderLevel: d(1000), daysLeft: 12.5 }),
    item('Маска', 0),
  ],
) {
  const inventory = {
    searchInventory: vi.fn(async () => ({ items, totalItems: items.length })),
    lowStock: vi.fn(async () => ({ count: 1 })),
  };
  const locale = { get: () => ({ productUnit: { ML: { short: 'мл' } } }) };
  const tool = new ListStockTool(
    inventory as never,
    locale as never,
    testLinks(),
  );
  return { tool, inventory };
}

describe('list_stock', () => {
  it('lists stock with human quantities, minimum and days left', async () => {
    const { tool } = setup();
    const result = await tool.run(tool.input.parse({}), insightsContext());
    const text = plain(result.text);
    expect(text).not.toMatch(/NaN|undefined|null|—|\d+[.,]\d{3,}/);
    expect(text).toContain(
      'Заканчивается, дошли до минимального остатка: 1 товар. Список - low_only=true.',
    );
    expect(text).toContain(
      'Шампунь: осталось 4 200 мл, минимум 1 000 мл, хватит примерно на 12,5 дня при расходе последних 30 дней [product_id=p-Шампунь]',
    );
    expect(text).toContain('Маска: нет в наличии [product_id=p-Маска]');
    expect(text).toContain(
      `Проверить: https://klendo.by/app/locations/${LOC_1}/inventory`,
    );
  });

  it('reads only low stock by days left', async () => {
    const { tool, inventory } = setup();
    const result = await tool.run(
      tool.input.parse({ low_only: true }),
      insightsContext(),
    );
    expect(inventory.searchInventory).toHaveBeenCalledWith(
      LOC_1,
      expect.objectContaining({
        lowStock: true,
        orderBy: InventorySearchOrderBy.DAYS_LEFT,
      }),
    );
    expect(result.text).toContain('inventory?stock=low');
  });

  it('says when a search finds nothing', async () => {
    const { tool } = setup([]);
    const result = await tool.run(
      tool.input.parse({ query: 'лак' }),
      insightsContext(),
    );
    expect(result.text).toContain('Товаров по запросу «лак» на складе нет.');
  });
});
