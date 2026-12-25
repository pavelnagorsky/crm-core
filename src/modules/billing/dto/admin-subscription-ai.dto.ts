import { ApiProperty } from '@nestjs/swagger';
import { AiFeature } from '@prisma/client';
import { AiAccessCalculator } from '../compute/ai-access.calculator.js';
import { AI_FEATURES } from '../constants/ai-features.js';
import { SubscriptionWithPlan } from '../interfaces/subscription-with-plan.interface.js';

/** A feature of the AI in a subscription. */
export class AdminSubscriptionAiDto {
  @ApiProperty({ enum: AiFeature, enumName: 'AiFeature' })
  feature: AiFeature;

  @ApiProperty({
    description: 'False: the brand is blocked or its own limit is 0',
  })
  on: boolean;

  @ApiProperty({
    description:
      'One allowance until the first payment; an own limit replaces it',
  })
  isTrial: boolean;

  @ApiProperty({
    type: Number,
    nullable: true,
    description: 'Own requests a month of the brand; null: as in the plan',
  })
  monthlyLimit: number | null;

  @ApiProperty({ description: 'Requests a month without an own limit' })
  planMonthlyLimit: number;

  static listOf(
    subscription: SubscriptionWithPlan,
    isBlocked: boolean,
    now = new Date(),
  ): AdminSubscriptionAiDto[] {
    return Object.values(AiFeature).map((feature) => {
      const access = AiAccessCalculator.compute(
        feature,
        subscription,
        isBlocked,
        now,
      );
      return {
        feature,
        on: access.on,
        isTrial: access.on && access.renewsOn === null,
        monthlyLimit: subscription[AI_FEATURES[feature].limitField],
        planMonthlyLimit: AiAccessCalculator.planLimit(
          feature,
          subscription.plan,
        ),
      };
    });
  }
}
