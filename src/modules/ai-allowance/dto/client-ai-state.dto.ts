import { ApiProperty } from '@nestjs/swagger';
import { AiPackOfferDto } from '../../billing/dto/ai-pack-offer.dto.js';
import { AutoRenewalDto } from '../../billing/dto/auto-renewal.dto.js';
import { SavedCardDto } from '../../billing/dto/saved-card.dto.js';
import { SubscriptionPaymentDto } from '../../billing/dto/subscription-payment.dto.js';
import { ClientAiStatus } from '../enums/client-ai-status.enum.js';
import { ClientAiState } from '../interfaces/client-ai-state.interface.js';
import { ClientAiDialogsDto } from './client-ai-dialogs.dto.js';
import { ClientAiTermDto } from './client-ai-term.dto.js';
import { ClientAiTrialDto } from './client-ai-trial.dto.js';

/** The AI for clients of a business, for its cabinet. */
export class ClientAiStateDto {
  @ApiProperty({ description: 'false: the AI is not connected to Klendo now' })
  isAvailable: boolean;

  @ApiProperty({ enum: ClientAiStatus, enumName: 'ClientAiStatus' })
  status: ClientAiStatus;

  @ApiProperty({
    description:
      '«Попробовать ИИ»: neither this business nor this person has tried it',
  })
  canTry: boolean;

  @ApiProperty({ type: () => ClientAiTrialDto })
  trial: ClientAiTrialDto;

  @ApiProperty({
    type: () => ClientAiTermDto,
    nullable: true,
    description: 'null: nothing was paid',
  })
  term: ClientAiTermDto | null;

  @ApiProperty({
    type: () => ClientAiDialogsDto,
    nullable: true,
    description: 'null: the AI does not work, there is nothing to count in',
  })
  dialogs: ClientAiDialogsDto | null;

  @ApiProperty({
    type: () => AiPackOfferDto,
    isArray: true,
    description: 'Without amounts: «Написать нам»',
  })
  packs: AiPackOfferDto[];

  @ApiProperty({ type: () => SubscriptionPaymentDto, nullable: true })
  pendingPayment: SubscriptionPaymentDto | null;

  @ApiProperty({
    type: () => AutoRenewalDto,
    nullable: true,
    description:
      'null: it is off and cannot be switched on: no card or nothing to renew',
  })
  autoRenewal: AutoRenewalDto | null;

  @ApiProperty({
    type: () => SavedCardDto,
    nullable: true,
    description: 'The one card of the business, for the plan and for the AI',
  })
  card: SavedCardDto | null;

  static of(state: ClientAiState): ClientAiStateDto {
    const { terms, usage, pendingPayment } = state;
    return Object.assign(new ClientAiStateDto(), {
      isAvailable: state.isAvailable,
      status: usage.status,
      canTry: state.canTry,
      trial: ClientAiTrialDto.of(terms),
      term: ClientAiTermDto.of(terms),
      dialogs: usage.current && ClientAiDialogsDto.of(usage.current),
      packs: state.offers.map(AiPackOfferDto.fromEntity),
      pendingPayment:
        pendingPayment && SubscriptionPaymentDto.fromEntity(pendingPayment),
      autoRenewal: AutoRenewalDto.of(state.autoRenewal),
      card: SavedCardDto.of(state.card),
    });
  }
}
