import { ApiProperty } from '@nestjs/swagger';
import { AdminSubscriptionDetails } from '../interfaces/admin-subscription-details.interface.js';
import { AutoRenewalDto } from './auto-renewal.dto.js';
import { SavedCardDto } from './saved-card.dto.js';
import { AdminSubscriptionAiDto } from './admin-subscription-ai.dto.js';
import { AdminSubscriptionEventDto } from './admin-subscription-event.dto.js';
import { AdminSubscriptionItemDto } from './admin-subscription-item.dto.js';
import { AdminSubscriptionPaymentDto } from './admin-subscription-payment.dto.js';

export class AdminSubscriptionDetailsResponseDto extends AdminSubscriptionItemDto {
  @ApiProperty({ example: 'BY' })
  pricingCountry: string;

  @ApiProperty({ example: 'BYN' })
  currency: string;

  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  trialUserId: string | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  graceExtendedUntil: Date | null;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'Owner comment of the open network plan request',
  })
  customPlanRequestComment: string | null;

  @ApiProperty({
    type: () => AutoRenewalDto,
    isArray: true,
    description: 'What renews itself, the plan first',
  })
  renewals: AutoRenewalDto[];

  @ApiProperty({ type: () => SavedCardDto, nullable: true })
  card: SavedCardDto | null;

  @ApiProperty({ type: () => AdminSubscriptionAiDto, isArray: true })
  ai: AdminSubscriptionAiDto[];

  @ApiProperty({
    type: () => AdminSubscriptionPaymentDto,
    isArray: true,
    description:
      'Latest payments, newest first; the full list is /admin/billing/payments?brandId=',
  })
  payments: AdminSubscriptionPaymentDto[];

  @ApiProperty({
    type: () => AdminSubscriptionEventDto,
    isArray: true,
    description: 'Latest events, newest first',
  })
  events: AdminSubscriptionEventDto[];

  static fromDetails(
    details: AdminSubscriptionDetails,
  ): AdminSubscriptionDetailsResponseDto {
    return Object.assign(
      AdminSubscriptionItemDto.fill(
        new AdminSubscriptionDetailsResponseDto(),
        details,
      ),
      {
        pricingCountry: details.pricingCountry,
        currency: details.currency,
        trialUserId: details.subscription.trialUserId,
        graceExtendedUntil: details.subscription.graceExtendedUntil,
        customPlanRequestComment:
          details.subscription.customPlanRequestComment ?? null,
        renewals: details.renewals.map(AutoRenewalDto.of),
        card: SavedCardDto.of(details.card),
        ai: AdminSubscriptionAiDto.listOf(
          details.subscription,
          details.view.isBlocked,
        ),
        payments: details.payments.map((p) =>
          AdminSubscriptionPaymentDto.fromAdmin(p, details.brandName),
        ),
        events: details.events.map(AdminSubscriptionEventDto.fromEntity),
      },
    );
  }
}
