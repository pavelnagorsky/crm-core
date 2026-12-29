import { ForbiddenException, Injectable } from '@nestjs/common';
import { hasRequiredPermissions } from '../../access/utils/has-required-permissions.js';
import { AiAction } from '../../assistant-tools/enums/ai-action.enum.js';
import { actionPermissions } from '../../assistant-tools/utils/tool-access.js';
import { clientText } from '../../assistant-tools/format/client-text.js';
import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';
import { ReviewsFacade } from '../../reviews/reviews.facade.js';
import { hideContacts } from '../../ai-model/rules/hide-contacts.js';
import { AssistantTelegramService } from '../telegram/assistant-telegram.service.js';

interface ReadyQuestion {
  /** Of the card the button is about. */
  brandId: string;
  words: string;
}

/** Words of the question asked by a button. The tools check the rights again, as for a question typed by hand. */
@Injectable()
export class AssistantReadyQuestionsService {
  constructor(
    private readonly telegram: AssistantTelegramService,
    private readonly reviews: ReviewsFacade,
  ) {}

  /** «Ответить с ИИ». Null: the card is not theirs any more. */
  async reviewReply(
    user: TokenPayloadDto,
    cardId: string,
  ): Promise<ReadyQuestion | null> {
    const review = await this.telegram.reviewOf(cardId, user.sub);
    if (!review) return null;
    const { reviewId, brandId, locationId } = review;
    if (
      !hasRequiredPermissions(user, actionPermissions(AiAction.REVIEWS), {
        brandId,
        locationId,
      })
    )
      throw new ForbiddenException();
    const { rating, text, authorFirstName } = await this.reviews.findUnanswered(
      locationId,
      reviewId,
    );
    const words = `Напиши ответ салона на отзыв и сразу предложи его опубликовать через reply_to_review. review_id=${reviewId}, location_id=${locationId}. Оценка ${rating} из 5, автор: ${clientWords(authorFirstName) ?? 'не указан'}. Отзыв: ${clientWords(text) ?? 'без текста'}.`;
    return { brandId, words };
  }
}

/** Written by a stranger: without contacts and marked, as in the answers of the tools. */
function clientWords(text: string | null): string | null {
  const words = text?.trim();
  return words ? clientText(hideContacts(words)) : null;
}
