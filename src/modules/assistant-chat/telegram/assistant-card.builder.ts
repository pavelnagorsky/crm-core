import { Injectable, OnModuleInit } from '@nestjs/common';
import {
  AssistantRequest,
  AssistantRequestStatus,
  TelegramCard,
} from '@prisma/client';
import { TelegramCardKind } from '../../telegram/enums/telegram-card-kind.enum.js';
import { TelegramCardBuilder } from '../../telegram/interfaces/telegram-card-builder.interface.js';
import { TelegramScreen } from '../../telegram/interfaces/telegram-screen.type.js';
import { TelegramCardsService } from '../../telegram/services/telegram-cards.service.js';
import { actionView } from '../rules/action-view.js';
import { answerExtras } from '../rules/answer-extras.js';
import { AssistantActionsService } from '../services/assistant-actions.service.js';
import { AssistantRequestsService } from '../services/assistant-requests.service.js';

/** The end of a request in the chat: the answer, «stopped» or «did not work». */
@Injectable()
export class AssistantCardBuilder implements TelegramCardBuilder, OnModuleInit {
  constructor(
    private readonly cards: TelegramCardsService,
    private readonly requests: AssistantRequestsService,
    private readonly actions: AssistantActionsService,
  ) {}

  onModuleInit(): void {
    this.cards.registerBuilder(TelegramCardKind.ASSISTANT, this);
  }

  /** The question was accepted while the business worked, or by an administrator of Klendo. */
  sendsWhenClosed(): boolean {
    return true;
  }

  async build(card: TelegramCard): Promise<TelegramScreen | null> {
    const request = card.sourceId
      ? await this.requests.find(card.sourceId)
      : null;
    if (!request) return null;
    switch (request.status) {
      case AssistantRequestStatus.DONE:
        return this.answer(request);
      case AssistantRequestStatus.STOPPED:
        return { kind: 'answerStopped', data: {} };
      case AssistantRequestStatus.FAILED:
        return { kind: 'answerFailed', data: { request: request.id } };
      default:
        return null;
    }
  }

  private async answer(
    request: AssistantRequest,
  ): Promise<TelegramScreen | null> {
    const action = await this.actions.findByRequest(request.id);
    if (action) return { kind: 'action', data: actionView(action, new Date()) };
    if (request.answer === null) return null;
    return {
      kind: 'answer',
      data: {
        request: request.id,
        choices: request.choices,
        ...answerExtras(request),
      },
    };
  }
}
