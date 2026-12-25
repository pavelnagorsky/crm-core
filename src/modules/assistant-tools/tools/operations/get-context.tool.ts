import { Injectable } from '@nestjs/common';
import { AiAccessLevel, Location } from '@prisma/client';
import { z } from 'zod';
import { Claim } from '../../../access/enums/claim.enum.js';
import { PermissionScopeIds } from '../../../access/interfaces/permission-scope-ids.interface.js';
import { Read } from '../../../access/utils/permission.js';
import { BrandService } from '../../../brand/services/brand.service.js';
import { LocationService } from '../../../location/services/location.service.js';
import { StaffService } from '../../../staff/services/staff.service.js';
import { TimeUtils } from '../../../../shared/time/time.utils.js';
import { TOOL_ACTIONS } from '../../constants/tool-actions.js';
import { TOOL_SECTIONS } from '../../constants/tool-sections.js';
import { ToolAudience } from '../../enums/tool-audience.enum.js';
import { ToolKind } from '../../enums/tool-kind.enum.js';
import { AccessReach } from '../../enums/access-reach.enum.js';
import { ToolLocations } from '../../enums/tool-locations.enum.js';
import { timeText, weekdayDayText } from '../../../../shared/time/date-text.js';
import { idTail } from '../../format/id-tail.js';
import { AssistantTool } from '../../interfaces/assistant-tool.interface.js';
import { ToolAccessRow } from '../../interfaces/tool-access-row.interface.js';
import { ToolResult } from '../../interfaces/tool-result.interface.js';
import { ToolRunContext } from '../../interfaces/tool-run-context.interface.js';
import { toolText } from '../../utils/tool-result.js';
import { shortWeekday } from './day-words.js';
import { accessReach } from '../../utils/tool-access.js';

const input = z.object({});

type Input = z.infer<typeof input>;

/** «В следующую среду» is at most this far. */
const DAYS_AHEAD = 13;

const LEVEL_TEXT: Readonly<Record<AiAccessLevel, string>> = {
  [AiAccessLevel.READ]:
    'Доступ: только смотреть, менять в Klendo ничего нельзя.',
  [AiAccessLevel.WRITE]:
    'Доступ: смотреть и менять. Что можно менять - в строке каждого филиала.',
};

/** Today, the connected locations and what the connection may do: the first call of a conversation. */
@Injectable()
export class GetContextTool implements AssistantTool<Input> {
  readonly name = 'get_context';
  readonly description =
    'Call first. Today and the current time in each connected location, the dates of the next days, the locations (name, address, time zone, currency, location_id), the brand, the access level, which sections the person may read and, with write access, what they may change. Pass location_id from here to other tools.';
  readonly input = input;
  readonly audience = ToolAudience.SALON;
  readonly kind = ToolKind.READ;
  readonly permissions = [Read(Claim.LOCATION)];
  readonly locations = ToolLocations.MANY;

  constructor(
    private readonly locationService: LocationService,
    private readonly brands: BrandService,
    private readonly staff: StaffService,
  ) {}

  async run(_input: Input, ctx: ToolRunContext): Promise<ToolResult> {
    const [locations, brandName, profiles] = await Promise.all([
      this.locationService.findActiveByIds(ctx.readableLocationIds),
      ctx.brandId ? this.brands.findName(ctx.brandId) : null,
      this.staff.accessProfilesForUser(ctx.user.sub),
    ]);
    const ownStaff = new Map(profiles.map((row) => [row.locationId, row.id]));
    if (!locations.length)
      return toolText(
        'Нет доступных филиалов: их закрыли или к ним нет доступа. Проверьте в кабинете Klendo.',
      );
    return toolText([
      brandName && `Бренд: ${brandName}.`,
      LEVEL_TEXT[ctx.level],
      `Филиалы (${locations.length}):`,
      ...locations.flatMap((location) =>
        this.locationLines(location, ownStaff.get(location.id), ctx),
      ),
      this.daysAhead(locations[0], ctx.now),
      'Как пользоваться: id в квадратных скобках в конце строки передавайте в следующие вызовы как есть. Даты и время - в часовом поясе филиала.',
    ]);
  }

  /** «Ближайшие дни: пт 2026-12-25, сб 2026-12-26»: a model counts weekdays badly. */
  private daysAhead({ timezone }: Location, now: Date): string {
    const today = TimeUtils.zonedDateStr(now, timezone);
    const days = Array.from({ length: DAYS_AHEAD }, (_, index) => {
      const day = TimeUtils.addDaysStr(today, index + 1);
      return `${shortWeekday(day)} ${day}`;
    });
    return `Ближайшие дни: ${days.join(', ')}.`;
  }

  private locationLines(
    location: Location,
    ownStaffId: string | undefined,
    ctx: ToolRunContext,
  ): string[] {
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
      `Сегодня ${weekdayDayText(today, location.timezone, ctx.now)} (${today}), сейчас ${timeText(ctx.now, location.timezone)}.`,
      ownStaffId &&
        `Человек сам работает здесь, «мои записи» - его ${idTail({ staff_id: ownStaffId })}.`,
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
      const reach = accessReach(ctx.user, row, scope);
      if (!reach) return [];
      const own = reach === AccessReach.OWN ? ', только свои' : '';
      return [`${row.title}${own} (${row.tools.join(', ')})`];
    });
  }
}
