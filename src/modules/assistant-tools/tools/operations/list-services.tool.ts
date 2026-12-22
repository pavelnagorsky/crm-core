import { Injectable } from '@nestjs/common';
import { DurationMode, ServiceKind } from '@prisma/client';
import { z } from 'zod';
import { ServiceCatalogSearchRequestDto } from '../../../services/catalog/dto/service-catalog-search-request.dto.js';
import { ServiceCatalogBundleItem } from '../../../services/catalog/interfaces/service-catalog-bundle-item.interface.js';
import { ServiceCatalogItem } from '../../../services/catalog/interfaces/service-catalog-item.js';
import { ServiceCatalogServiceItem } from '../../../services/catalog/interfaces/service-catalog-service-item.interface.js';
import { ServiceCatalogFacade } from '../../../services/catalog/service-catalog.facade.js';
import { ServiceCatalogKind } from '../../../services/enums/service-catalog-kind.enum.js';
import { ServiceSearchOrderBy } from '../../../services/enums/service-search-order-by.enum.js';
import { ServiceStatus } from '../../../services/enums/service-status.enum.js';
import { StaffService } from '../../../staff/services/staff.service.js';
import { OrderDirection } from '../../../../shared/enums/order-direction.enum.js';
import { russianPlural } from '../../../../shared/i18n/russian-plural.js';
import { TOOL_TEXT } from '../../constants/tool-error-messages.js';
import { TOOL_PAGE_SIZE } from '../../constants/tool-limits.js';
import { ToolAudience } from '../../enums/tool-audience.enum.js';
import { ToolKind } from '../../enums/tool-kind.enum.js';
import { idTail } from '../../format/id-tail.js';
import { moneyText } from '../../format/money-text.js';
import { pageText } from '../../format/page-text.js';
import { locationIdInput, pageInput } from '../../inputs/common.inputs.js';
import { AssistantTool } from '../../interfaces/assistant-tool.interface.js';
import { ToolResult } from '../../interfaces/tool-result.interface.js';
import { ToolRunContext } from '../../interfaces/tool-run-context.interface.js';
import { toolError, toolText } from '../../utils/tool-result.js';
import { durationText } from './day-words.js';
import { CabinetLinks } from '../../services/cabinet-links.service.js';
import { AiSection } from '../../enums/ai-section.enum.js';
import { sectionPermissions } from '../../utils/tool-sections.js';
import { validateDto } from '../../../../shared/validation/validate-dto.js';

const input = z.object({
  location_id: locationIdInput,
  search: z
    .string()
    .trim()
    .min(1)
    .max(255)
    .optional()
    .describe('Words of the service title or description.'),
  page: pageInput,
});

type Input = z.infer<typeof input>;

/** The active services and bundles of the catalog with price, length and who performs them. */
@Injectable()
export class ListServicesTool implements AssistantTool<Input> {
  readonly name = 'list_services';
  readonly description =
    'Active services and bundles of one location: price list price, length, who performs each, 20 per page by category. Ends with service_id or bundle_id. For the exact price with a staff member and time call find_free_slots.';
  readonly input = input;
  readonly audience = ToolAudience.SALON;
  readonly kind = ToolKind.READ;
  readonly permissions = sectionPermissions(AiSection.SERVICES);

  constructor(
    private readonly catalog: ServiceCatalogFacade,
    private readonly staff: StaffService,
    private readonly links: CabinetLinks,
  ) {}

  async run(input: Input, ctx: ToolRunContext): Promise<ToolResult> {
    const location = ctx.location;
    if (!location)
      return toolError(TOOL_TEXT.locationRequired, 'LOCATION_REQUIRED');
    const [{ items, totalItems }, staff] = await Promise.all([
      this.catalog.search(
        location.id,
        validateDto(ServiceCatalogSearchRequestDto, {
          search: input.search,
          status: ServiceStatus.ACTIVE,
          page: input.page,
          pageSize: TOOL_PAGE_SIZE,
          orderBy: ServiceSearchOrderBy.CATEGORY,
          orderDirection: OrderDirection.ASC,
        }),
      ),
      this.staff.listActiveWithServices(location.id),
    ]);
    const performers = new Map<string, string[]>();
    for (const member of staff)
      for (const { serviceId } of member.staffServices)
        performers.set(serviceId, [
          ...(performers.get(serviceId) ?? []),
          member.name,
        ]);

    return toolText([
      `Услуги, ${location.name}${input.search ? `, поиск «${input.search}»` : ''}.`,
      totalItems === 0
        ? input.search
          ? 'Ничего не нашлось. Попробуйте другое слово.'
          : 'Активных услуг нет.'
        : 'Цена - из прайса. Итог с сотрудником, временем и акциями показывает find_free_slots.',
      ...items.map((item) => this.line(item, location.currency, performers)),
      totalItems > 0 && pageText(input.page, items.length, totalItems),
      this.links.check(this.links.services(location.id)),
    ]);
  }

  private line(
    item: ServiceCatalogItem,
    currency: string,
    performers: Map<string, string[]>,
  ): string {
    const category = item.categoryName ? `${item.categoryName}: ` : '';
    return item.kind === ServiceCatalogKind.SERVICE
      ? `${category}${this.serviceText(item, currency, performers)}`
      : `${category}${this.bundleText(item, currency)}`;
  }

  private serviceText(
    item: ServiceCatalogServiceItem,
    currency: string,
    performers: Map<string, string[]>,
  ): string {
    const hourly = item.durationMode === DurationMode.RANGE;
    const price = `${moneyText(item.price, currency)}${hourly ? ' в час' : ''}`;
    const length =
      hourly && item.durationMinMinutes && item.durationMaxMinutes
        ? `от ${durationText(item.durationMinMinutes)} до ${durationText(item.durationMaxMinutes)}`
        : durationText(item.durationMinutes);
    const group =
      item.serviceKind === ServiceKind.GROUP
        ? ` Групповое занятие${item.groupSeats ? `, ${item.groupSeats} ${russianPlural(item.groupSeats, 'место', 'места', 'мест')}` : ''}.`
        : '';
    const who = performers.get(item.id);
    const staff = who?.length
      ? ` Выполняют: ${who.join(', ')}.`
      : ' Некому выполнять: записаться нельзя.';
    return `${item.title} - ${price}, ${length}.${group}${staff} ${idTail({ service_id: item.id })}`;
  }

  private bundleText(item: ServiceCatalogBundleItem, currency: string): string {
    return `Комплекс «${item.title}»: ${item.itemTitles.join(', ')} - ${moneyText(item.price, currency)}, ${durationText(item.durationMinutes)}. ${idTail({ bundle_id: item.id })}`;
  }
}
