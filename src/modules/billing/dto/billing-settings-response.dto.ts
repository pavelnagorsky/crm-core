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
    description: 'US dollars a day the model may cost in the AI of the team',
  })
  aiDailySpendingLimit: number;

  @ApiProperty({
    description:
      'The same for the AI for clients: paid brands work up to the double',
  })
  aiClientDailySpendingLimit: number;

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
      aiClientDailySpendingLimit: settings.aiClientDailySpendingLimit,
      updatedAt: settings.updatedAt,
    });
  }
}
