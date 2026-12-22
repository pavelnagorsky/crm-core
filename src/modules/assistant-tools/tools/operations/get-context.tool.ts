import { Injectable } from '@nestjs/common';
import { AiAccessLevel, Location } from '@prisma/client';
import { z } from 'zod';
import { Claim } from '../../../access/enums/claim.enum.js';
import { PermissionScopeIds } from '../../../access/interfaces/permission-scope-ids.interface.js';
import { Read } from '../../../access/utils/permission.js';
import { BrandService } from '../../../brand/services/brand.service.js';
import { LocationService } from '../../../location/services/location.service.js';
import { TimeUtils } from '../../../../shared/time/time.utils.js';
import { TOOL_ACTIONS } from '../../constants/tool-actions.js';
import { TOOL_SECTIONS } from '../../constants/tool-sections.js';
import { ToolAudience } from '../../enums/tool-audience.enum.js';
import { ToolKind } from '../../enums/tool-kind.enum.js';
import { SectionReach } from '../../enums/section-reach.enum.js';
import { ToolLocations } from '../../enums/tool-locations.enum.js';
import { timeText } from '../../format/date-text.js';
import { idTail } from '../../format/id-tail.js';
import { AssistantTool } from '../../interfaces/assistant-tool.interface.js';
import { ToolAccessRow } from '../../interfaces/tool-access-row.interface.js';
import { ToolResult } from '../../interfaces/tool-result.interface.js';
import { ToolRunContext } from '../../interfaces/tool-run-context.interface.js';
import { toolText } from '../../utils/tool-result.js';
import { sectionReach } from '../../utils/tool-sections.js';
import { weekdayDayText } from './day-words.js';

const input = z.object({});

type Input = z.infer<typeof input>;

const LEVEL_TEXT: Readonly<Record<AiAccessLevel, string>> = {
  [AiAccessLevel.READ]:
    'Доступ: только смотреть. ИИ-агент читает данные и ничего не меняет в Klendo.',
  [AiAccessLevel.WRITE]:
    'Доступ: смотреть и менять. Что можно менять - в строке каждого филиала. Перед изменением спрашивайте человека.',
};

/** Today, the connected locations and what the connection may do: the first call of a conversation. */
@Injectable()
export class GetContextTool implements AssistantTool<Input> {
  readonly name = 'get_context';
  readonly description =
    'Call first. Today and the current time in each connected location, the locations (name, address, time zone, currency, location_id), the brand, the access level, which sections the person may read and, with write access, what they may change. Pass location_id from here to other tools.';
  readonly input = input;
  readonly audience = ToolAudience.SALON;
  readonly kind = ToolKind.READ;
  readonly permissions = [Read(Claim.LOCATION)];
  readonly locations = ToolLocations.MANY;

  constructor(
    private readonly locationService: LocationService,
    private readonly brands: BrandService,
  ) {}

  async run(_input: Input, ctx: ToolRunContext): Promise<ToolResult> {
    const [locations, brandName] = await Promise.all([
      this.locationService.findActiveByIds(ctx.readableLocationIds),
      ctx.brandId ? this.brands.findName(ctx.brandId) : null,
    ]);
    if (!locations.length)
      return toolText(
        'Нет доступных филиалов. Подключите ИИ-агента заново и выберите филиалы.',
      );
    return toolText([
      brandName && `Бренд: ${brandName}.`,
      LEVEL_TEXT[ctx.level],
      `Филиалы (${locations.length}):`,
      ...locations.flatMap((location) => this.locationLines(location, ctx)),
      'Как пользоваться: id в квадратных скобках в конце строки передавайте в следующие вызовы как есть. Даты и время - в часовом поясе филиала.',
    ]);
  }

  private locationLines(location: Location, ctx: ToolRunContext): string[] {
    const today = TimeUtils.zonedDateStr(ctx.now, location.timezone);
    const address = [location.city, location.addressLine]
      .filter(Boolean)
      .join(', ');
    const scope = { brandId: ctx.brandId, locationId: location.id };
    const sections = this.rows(TOOL_SECTIONS, ctx, scope);
    const actions =
      ctx.level === AiAccessLevel.WRITE
        ? this.rows(TOOL_ACTIONS, ctx, scope)
        : [];
    return [
      `${location.name}${address ? `, ${address}` : ''}. Часовой пояс ${location.timezone}, валюта ${location.currency}. ${idTail({ location_id: location.id })}`,
      `Сегодня ${weekdayDayText(today, location.timezone, ctx.now)}, сейчас ${timeText(ctx.now, location.timezone)}.`,
      sections.length
        ? `Можно смотреть: ${sections.join('; ')}.`
        : 'Смотреть в этом филиале нечего: нет прав на разделы.',
      ctx.level === AiAccessLevel.WRITE &&
        (actions.length
          ? `Можно менять: ${actions.join('; ')}.`
          : 'Менять в этом филиале нечего: нет прав.'),
    ].filter((line): line is string => !!line);
  }

  /** «записи и календарь, только свои (get_day, list_bookings)» for each row the person has in the location. */
  private rows(
    rows: readonly ToolAccessRow[],
    ctx: ToolRunContext,
    scope: PermissionScopeIds,
  ): string[] {
    return rows.flatMap((row) => {
      const reach = sectionReach(ctx.user, row, scope);
      if (!reach) return [];
      const own = reach === SectionReach.OWN ? ', только свои' : '';
      return [`${row.title}${own} (${row.tools.join(', ')})`];
    });
  }
}
