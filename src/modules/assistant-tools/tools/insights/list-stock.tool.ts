import { quantityText } from '../../../../shared/quantity/quantity-text.js';
import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { InventorySearchRequestDto } from '../../../inventory/dto/inventory-search-request.dto.js';
import { InventorySearchOrderBy } from '../../../inventory/enums/inventory-search-order-by.enum.js';
import { InventoryBalanceView } from '../../../inventory/interfaces/inventory-balance-view.interface.js';
import { InventoryFacade } from '../../../inventory/inventory.facade.js';
import { OrderDirection } from '../../../../shared/enums/order-direction.enum.js';
import { LocaleService } from '../../../../shared/i18n/locale.service.js';
import { TOOL_PAGE_SIZE } from '../../constants/tool-limits.js';
import { ToolAudience } from '../../enums/tool-audience.enum.js';
import { ToolKind } from '../../enums/tool-kind.enum.js';
import { idTail } from '../../format/id-tail.js';
import { pageText } from '../../format/page-text.js';
import { locationIdInput, pageInput } from '../../inputs/common.inputs.js';
import { AssistantTool } from '../../interfaces/assistant-tool.interface.js';
import { ToolResult } from '../../interfaces/tool-result.interface.js';
import { ToolRunContext } from '../../interfaces/tool-run-context.interface.js';
import { toolText } from '../../utils/tool-result.js';
import { CabinetLinks } from '../../services/cabinet-links.service.js';
import { countWord, daysText } from './report-text.js';
import { AiSection } from '../../enums/ai-section.enum.js';
import { sectionPermissions } from '../../utils/tool-access.js';
import { validateDto } from '../../../../shared/validation/validate-dto.js';

const input = z.object({
  location_id: locationIdInput,
  query: z
    .string()
    .trim()
    .min(1)
    .max(100)
    .optional()
    .describe('Product name, article or barcode.'),
  low_only: z
    .boolean()
    .default(false)
    .describe(
      'Only products that reached their minimum stock, those running out soonest first.',
    ),
  page: pageInput,
});

type Input = z.infer<typeof input>;

/** list_stock: the stock list of the location, as «Склад» shows it, and what runs out. */
@Injectable()
export class ListStockTool implements AssistantTool<Input> {
  readonly name = 'list_stock';
  readonly description =
    'Stock of the location: how much of each product is left, its minimum and how many days it lasts, and what is running out. 20 per page.';
  readonly input = input;
  readonly audience = ToolAudience.SALON;
  readonly kind = ToolKind.READ;
  readonly permissions = sectionPermissions(AiSection.INVENTORY);

  constructor(
    private readonly inventory: InventoryFacade,
    private readonly locale: LocaleService,
    private readonly links: CabinetLinks,
  ) {}

  async run(input: Input, ctx: ToolRunContext): Promise<ToolResult> {
    const location = ctx.location!;
    const dto = validateDto(InventorySearchRequestDto, {
      page: input.page,
      pageSize: TOOL_PAGE_SIZE,
      search: input.query,
      ...(input.low_only
        ? {
            lowStock: true,
            orderBy: InventorySearchOrderBy.DAYS_LEFT,
            orderDirection: OrderDirection.ASC,
          }
        : {
            orderBy: InventorySearchOrderBy.NAME,
            orderDirection: OrderDirection.ASC,
          }),
    });
    const [{ items, totalItems }, low] = await Promise.all([
      this.inventory.searchInventory(location.id, dto),
      this.inventory.lowStock(location.id),
    ]);
    const link = this.links.check(
      this.links.inventory(location.id, input.low_only),
    );
    const lowLine =
      low.count > 0
        ? `Заканчивается, дошли до минимального остатка: ${countWord(low.count, 'товар', 'товара', 'товаров')}. Список - low_only=true.`
        : 'Ничего не заканчивается: все товары выше минимального остатка.';
    if (totalItems === 0)
      return toolText([
        input.query
          ? `Товаров по запросу «${input.query}» на складе нет.`
          : input.low_only
            ? 'Ничего не заканчивается.'
            : 'На складе филиала пока нет товаров.',
        link,
      ]);
    return toolText([
      `${location.name}, склад.`,
      input.page === 1 && !input.low_only && lowLine,
      ...items.map((item) => this.line(item)),
      pageText(input.page, items.length, totalItems),
      link,
    ]);
  }

  private line(item: InventoryBalanceView): string {
    const unit = this.locale.get().productUnit[item.unit]?.short ?? '';
    const amount = (value: InventoryBalanceView['quantityOnHand']) =>
      `${quantityText(value)}${unit ? ` ${unit}` : ''}`;
    const facts = [
      item.outOfStock
        ? 'нет в наличии'
        : `осталось ${amount(item.quantityOnHand)}`,
      item.reorderLevel.greaterThan(0) &&
        `минимум ${amount(item.reorderLevel)}`,
      item.lowStock && !item.outOfStock && 'заканчивается',
      item.daysLeft !== null &&
        !item.outOfStock &&
        `хватит примерно на ${daysText(item.daysLeft)} при расходе последних 30 дней`,
    ].filter(Boolean);
    return `${item.name}: ${facts.join(', ')} ${idTail({ product_id: item.productId })}`;
  }
}
