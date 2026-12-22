import { Injectable } from '@nestjs/common';
import { AiAccessLevel, Location } from '@prisma/client';
import { z } from 'zod';
import { Claim } from '../../../access/enums/claim.enum.js';
import { hasRequiredPermissions } from '../../../access/utils/has-required-permissions.js';
import { Read } from '../../../access/utils/permission.js';
import { BrandService } from '../../../brand/services/brand.service.js';
import { LocationService } from '../../../location/services/location.service.js';
import { TimeUtils } from '../../../../shared/time/time.utils.js';
import { ToolAudience } from '../../enums/tool-audience.enum.js';
import { ToolKind } from '../../enums/tool-kind.enum.js';
import { ToolLocations } from '../../enums/tool-locations.enum.js';
import { timeText } from '../../format/date-text.js';
import { idTail } from '../../format/id-tail.js';
import { AssistantTool } from '../../interfaces/assistant-tool.interface.js';
import { ToolResult } from '../../interfaces/tool-result.interface.js';
import { ToolRunContext } from '../../interfaces/tool-run-context.interface.js';
import { toolText } from '../../utils/tool-result.js';
import { CONTEXT_SECTIONS } from './context-sections.js';
import { weekdayDayText } from './day-words.js';

const input = z.object({});

type Input = z.infer<typeof input>;

const LEVEL_TEXT: Readonly<Record<AiAccessLevel, string>> = {
  [AiAccessLevel.READ]:
    'Доступ: только смотреть. ИИ-агент читает данные и ничего не меняет в Klendo.',
  [AiAccessLevel.WRITE]:
    'Доступ: смотреть и менять. ИИ-агент может записывать клиентов, переносить и отменять записи, отвечать на отзывы.',
};

/** Today, the connected locations and what the connection may do: the first call of a conversation. */
@Injectable()
export class GetContextTool implements AssistantTool<Input> {
  readonly name = 'get_context';
  readonly description =
    'Call first. Today and the current time in each connected location, the locations (name, address, time zone, currency, location_id), the brand, the access level and which sections the person may read. Pass location_id from here to other tools.';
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
    const readable = ctx.locationIds.filter((locationId) =>
      hasRequiredPermissions(ctx.user, this.permissions, {
        brandId: ctx.brandId,
        locationId,
      }),
    );
    const [locations, brandName] = await Promise.all([
      this.locationService.findActiveByIds(readable),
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
    const sections = CONTEXT_SECTIONS.flatMap((section) => {
      const scope = { brandId: ctx.brandId, locationId: location.id };
      if (hasRequiredPermissions(ctx.user, section.full, scope))
        return [`${section.title} (${section.tools.join(', ')})`];
      if (section.own && hasRequiredPermissions(ctx.user, section.own, scope))
        return [`${section.title}, только свои (${section.tools.join(', ')})`];
      return [];
    });
    return [
      `${location.name}${address ? `, ${address}` : ''}. Часовой пояс ${location.timezone}, валюта ${location.currency}. ${idTail({ location_id: location.id })}`,
      `Сегодня ${weekdayDayText(today, location.timezone, ctx.now)}, сейчас ${timeText(ctx.now, location.timezone)}.`,
      sections.length
        ? `Можно смотреть: ${sections.join('; ')}.`
        : 'Смотреть в этом филиале нечего: нет прав на разделы.',
    ];
  }
}
