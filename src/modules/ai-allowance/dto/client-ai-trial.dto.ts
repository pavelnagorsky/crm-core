import { ApiProperty } from '@nestjs/swagger';
import { AiFeature } from '@prisma/client';
import { AI_FEATURES } from '../../billing/constants/ai-features.js';
import { AiAddonTerms } from '../../billing/interfaces/ai-addon-terms.interface.js';

const { trialDays, trialLimit } = AI_FEATURES[AiFeature.CLIENT_BOOKING];

export class ClientAiTrialDto {
  @ApiProperty({ example: 14 })
  days: number;

  @ApiProperty({
    example: 50,
    description: 'Ends with its days or its dialogues, whichever is first',
  })
  dialogs: number;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  startedAt: Date | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  endsAt: Date | null;

  static of({ addon }: AiAddonTerms): ClientAiTrialDto {
    return Object.assign(new ClientAiTrialDto(), {
      days: trialDays,
      dialogs: trialLimit,
      startedAt: addon?.trialStartedAt ?? null,
      endsAt: addon?.trialEndsAt ?? null,
    });
  }
}
