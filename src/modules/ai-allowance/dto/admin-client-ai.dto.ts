import { ApiProperty } from '@nestjs/swagger';
import { AdminSubscriptionPaymentDto } from '../../billing/dto/admin-subscription-payment.dto.js';
import { AiOwnPackDto } from '../../billing/dto/ai-own-pack.dto.js';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { ClientAiStatus } from '../enums/client-ai-status.enum.js';
import { AdminClientAi } from '../interfaces/admin-client-ai.interface.js';
import { AdminClientAiMonthDto } from './admin-client-ai-month.dto.js';
import { ClientAiDialogsDto } from './client-ai-dialogs.dto.js';
import { ClientAiTermDto } from './client-ai-term.dto.js';
import { ClientAiTrialDto } from './client-ai-trial.dto.js';

/** The AI for clients of a business, for the administrators of Klendo. */
export class AdminClientAiDto {
  @ApiProperty({ enum: ClientAiStatus, enumName: 'ClientAiStatus' })
  status: ClientAiStatus;

  @ApiProperty({ description: 'false: switched off by Klendo' })
  enabled: boolean;

  @ApiProperty({
    type: () => AiOwnPackDto,
    nullable: true,
    description: 'Agreed for this business, from the next payment',
  })
  ownPack: AiOwnPackDto | null;

  @ApiProperty({ type: () => ClientAiTrialDto })
  trial: ClientAiTrialDto;

  @ApiProperty({ type: () => ClientAiTermDto, nullable: true })
  term: ClientAiTermDto | null;

  @ApiProperty({ type: () => ClientAiDialogsDto, nullable: true })
  dialogs: ClientAiDialogsDto | null;

  @ApiProperty({
    type: () => AdminClientAiMonthDto,
    isArray: true,
    description: 'Paid and given ones, the last first',
  })
  months: AdminClientAiMonthDto[];

  @ApiProperty({
    type: String,
    example: '1.2345',
    description: 'US dollars from the first day of this month',
  })
  cost: string;

  @ApiProperty({
    type: () => AdminSubscriptionPaymentDto,
    isArray: true,
    description: 'The latest ones for the AI',
  })
  payments: AdminSubscriptionPaymentDto[];

  static of(ai: AdminClientAi): AdminClientAiDto {
    const { terms, usage } = ai;
    const { addon } = terms;
    return Object.assign(new AdminClientAiDto(), {
      status: usage.status,
      enabled: !addon?.disabledAt,
      ownPack:
        addon?.customDialogs && addon.customPrice
          ? {
              dialogs: addon.customDialogs,
              price: MoneyUtils.format(addon.customPrice),
            }
          : null,
      trial: ClientAiTrialDto.of(terms),
      term: ClientAiTermDto.of(terms),
      dialogs: usage.current && ClientAiDialogsDto.of(usage.current),
      months: ai.months.map(AdminClientAiMonthDto.of),
      cost: ai.cost.toFixed(4),
      payments: ai.payments.map((payment) =>
        AdminSubscriptionPaymentDto.fromAdmin(payment, ai.brandName),
      ),
    });
  }
}
