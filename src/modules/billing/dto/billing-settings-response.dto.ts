import { ApiProperty } from '@nestjs/swagger';
import { BillingSettings } from '@prisma/client';

export class BillingSettingsResponseDto {
  @ApiProperty({ example: 'BY' })
  defaultCountryCode: string;

  @ApiProperty()
  trialDays: number;

  @ApiProperty()
  graceDays: number;

  @ApiProperty({ type: [Number], example: [7, 3, 1] })
  reminderDaysBefore: number[];

  @ApiProperty()
  paymentRequestTtlDays: number;

  @ApiProperty()
  pendingRequestGraceDays: number;

  @ApiProperty()
  enforcementEnabled: boolean;

  @ApiProperty({
    description:
      'US dollars a day the model may cost in each feature of the AI',
  })
  aiDailySpendingLimit: number;

  @ApiProperty({ type: String, format: 'date-time' })
  updatedAt: Date;

  static fromEntity(settings: BillingSettings): BillingSettingsResponseDto {
    return Object.assign(new BillingSettingsResponseDto(), {
      defaultCountryCode: settings.defaultCountryCode,
      trialDays: settings.trialDays,
      graceDays: settings.graceDays,
      reminderDaysBefore: settings.reminderDaysBefore,
      paymentRequestTtlDays: settings.paymentRequestTtlDays,
      pendingRequestGraceDays: settings.pendingRequestGraceDays,
      enforcementEnabled: settings.enforcementEnabled,
      aiDailySpendingLimit: settings.aiDailySpendingLimit,
      updatedAt: settings.updatedAt,
    });
  }
}
