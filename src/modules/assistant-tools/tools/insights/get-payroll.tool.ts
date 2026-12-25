import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { Claim } from '../../../access/enums/claim.enum.js';
import { Read } from '../../../access/utils/permission.js';
import { PayrollFacade } from '../../../payroll/payroll.facade.js';
import { StaffAccessService } from '../../../staff/services/staff-access.service.js';
import { StaffService } from '../../../staff/services/staff.service.js';
import { TimeUtils } from '../../../../shared/time/time.utils.js';
import { ToolAudience } from '../../enums/tool-audience.enum.js';
import { ToolKind } from '../../enums/tool-kind.enum.js';
import { ToolPeriod } from '../../enums/tool-period.enum.js';
import { dayText, periodText } from '../../../../shared/time/date-text.js';
import { idTail } from '../../format/id-tail.js';
import { moneyText } from '../../format/money-text.js';
import { resolvePeriod } from '../../format/resolve-period.js';
import { locationIdInput, periodInput } from '../../inputs/common.inputs.js';
import { AssistantTool } from '../../interfaces/assistant-tool.interface.js';
import { ToolResult } from '../../interfaces/tool-result.interface.js';
import { ToolRunContext } from '../../interfaces/tool-run-context.interface.js';
import { toolError, toolText } from '../../utils/tool-result.js';
import { CabinetLinks } from '../../services/cabinet-links.service.js';
import { INSIGHTS_TEXT } from './constants/insights-texts.js';
import { unfinishedText } from './report-range.js';
import { countWord } from './report-text.js';
import { AiSection } from '../../enums/ai-section.enum.js';
import { sectionPermissions } from '../../utils/tool-access.js';

const input = z.object({
  location_id: locationIdInput,
  staff_id: z
    .uuid()
    .optional()
    .describe(
      'Staff member from list_staff. Optional for a person who sees only their own pay.',
    ),
  ...periodInput,
  period: z
    .enum(ToolPeriod)
    .default(ToolPeriod.THIS_MONTH)
    .describe(
      'Period word, this month by default as on the pay card. "custom" needs from and to.',
    ),
});

type Input = z.infer<typeof input>;

/** get_payroll: accrued for a period and the last payout of one staff member, as the pay card of the staff page. */
@Injectable()
export class GetPayrollTool implements AssistantTool<Input> {
  readonly name = 'get_payroll';
  readonly description =
    'How much a staff member has accrued for a period and when the last payout was, as the pay card of the staff page. A person who sees only their own pay gets their own.';
  readonly input = input;
  readonly audience = ToolAudience.SALON;
  readonly kind = ToolKind.READ;
  readonly permissions = sectionPermissions(AiSection.PAYROLL);

  constructor(
    private readonly payroll: PayrollFacade,
    private readonly access: StaffAccessService,
    private readonly staff: StaffService,
    private readonly links: CabinetLinks,
  ) {}

  async run(input: Input, ctx: ToolRunContext): Promise<ToolResult> {
    const location = ctx.location!;
    const full = Read(Claim.PAYROLL);
    const own = Read(Claim.PAYROLL_OWN);
    let staffId = input.staff_id;
    if (staffId)
      await this.access.assertStaff(ctx.user, location.id, staffId, full, own);
    else
      staffId = await this.access.resolveStaffId(
        ctx.user,
        location.id,
        full,
        own,
      );
    if (!staffId)
      return toolError(INSIGHTS_TEXT.staffRequired, 'STAFF_REQUIRED');

    const period = resolvePeriod(input, location.timezone, ctx.now);
    if (!period)
      return toolError(INSIGHTS_TEXT.invalidPeriod, 'INVALID_PERIOD');
    const [names, summary] = await Promise.all([
      this.staff.namesByIds([staffId]),
      this.payroll.staffSummary(
        location.id,
        staffId,
        period.from,
        TimeUtils.addDaysStr(period.toExclusive, -1),
      ),
    ]);
    const name = names.get(staffId);
    if (!name)
      return toolError(
        'Сотрудник не нашёлся. Список - в list_staff.',
        'NOT_FOUND',
      );
    const { accrued, lastPaid } = summary;
    const tz = location.timezone;
    const day = (date: Date) => TimeUtils.dateOnlyStr(date);
    return toolText([
      `${name}, ${location.name}, ${periodText(period.from, period.toExclusive, tz, ctx.now)}. ${idTail({ staff_id: staffId })}`,
      unfinishedText({ location, word: input.period, period, ctx }),
      `Начислено: ${moneyText(accrued.total, accrued.currency)} - ${countWord(accrued.count, 'начисление', 'начисления', 'начислений')}.`,
      accrued.outsidePeriodCount > 0 &&
        `Ещё не в расчётном периоде: ${countWord(accrued.outsidePeriodCount, 'начисление', 'начисления', 'начислений')}.`,
      lastPaid
        ? `Последняя выплата: ${moneyText(lastPaid.total, accrued.currency)} за ${periodText(day(lastPaid.startDate), TimeUtils.addDaysStr(day(lastPaid.endDate), 1), tz, ctx.now)}${lastPaid.name ? ` («${lastPaid.name}»)` : ''}, выплачено ${dayText(lastPaid.paidAt, tz, ctx.now)}.`
        : 'Выплат ещё не было.',
      this.links.check(this.links.payroll(location.id)),
    ]);
  }
}
