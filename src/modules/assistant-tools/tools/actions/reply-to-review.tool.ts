import { Injectable } from '@nestjs/common';
import { ReviewStatus } from '@prisma/client';
import { z } from 'zod';
import { auditActorFromToken } from '../../../audit/utils/audit-actor-from-token.js';
import { REVIEW_REPLY_MAX_LENGTH } from '../../../reviews/constants/reviews.constants.js';
import { SaveReviewReplyDto } from '../../../reviews/dto/save-review-reply.dto.js';
import { ReviewsFacade } from '../../../reviews/reviews.facade.js';
import { validateDto } from '../../../../shared/validation/validate-dto.js';
import { AiAction } from '../../enums/ai-action.enum.js';
import { ToolAudience } from '../../enums/tool-audience.enum.js';
import { ToolKind } from '../../enums/tool-kind.enum.js';
import { flatText } from '../../format/flat-text.js';
import { locationIdInput } from '../../inputs/common.inputs.js';
import { AssistantTool } from '../../interfaces/assistant-tool.interface.js';
import { ToolPreviewResult } from '../../interfaces/tool-preview.interface.js';
import { ToolResult } from '../../interfaces/tool-result.interface.js';
import { ToolRunContext } from '../../interfaces/tool-run-context.interface.js';
import { CabinetLinks } from '../../services/cabinet-links.service.js';
import { locationRequired, toolText } from '../../utils/tool-result.js';
import { actionPermissions } from '../../utils/tool-access.js';

const input = z.object({
  location_id: locationIdInput,
  review_id: z
    .uuid()
    .describe('review_id from the end of a list_reviews line.'),
  text: z
    .string()
    .trim()
    .min(1)
    .max(REVIEW_REPLY_MAX_LENGTH)
    .describe('The reply in the salon voice, plain text.'),
});

type Input = z.infer<typeof input>;

/**
 * PUT locations/:id/reviews/:id/reply for a review without a reply. A review that has one keeps it: the cabinet
 * replaces replies, an AI agent does not.
 */
@Injectable()
export class ReplyToReviewTool implements AssistantTool<Input> {
  readonly name = 'reply_to_review';
  readonly description =
    'Reply to a review that has no reply yet (list_reviews with unanswered). A review with another reply keeps it. The reply is shown under the review on the booking page.';
  readonly input = input;
  readonly audience = ToolAudience.SALON;
  readonly kind = ToolKind.WRITE;
  readonly permissions = actionPermissions(AiAction.REVIEWS);

  constructor(
    private readonly reviews: ReviewsFacade,
    private readonly links: CabinetLinks,
  ) {}

  async preview(input: Input, ctx: ToolRunContext): Promise<ToolPreviewResult> {
    const location = ctx.location;
    if (!location) return { refusal: locationRequired() };
    const review = await this.reviews.findUnanswered(
      location.id,
      input.review_id,
    );
    const author = [review.authorFirstName, review.authorLastName]
      .filter(Boolean)
      .join(' ');
    return {
      preview: {
        titles: {
          ask: 'Опубликовать ответ?',
          done: 'Ответ опубликован',
          notDone: 'Ответ не опубликован',
        },
        subject: `${author || 'Клиент'}, оценка ${review.rating}`,
        when: null,
        changes: [],
        lines: [
          ...(review.text ? [`Отзыв: «${flatText(review.text)}»`] : []),
          'Ваш ответ:',
        ],
        quote: input.text,
        place: location.name,
        notice:
          review.status === ReviewStatus.PUBLISHED
            ? 'Его увидят все на странице онлайн-записи.'
            : 'Отзыв скрыт со страницы записи, ответ будет виден только в кабинете.',
        confirm: [{ label: 'Опубликовать', danger: false }],
        drop: 'Не отвечать',
        other: 'Другой вариант',
      },
    };
  }

  async run(input: Input, ctx: ToolRunContext): Promise<ToolResult> {
    const location = ctx.location;
    if (!location) return locationRequired();
    const dto = validateDto(SaveReviewReplyDto, { text: input.text });
    // A reply saved in the cabinet between the agent's read and this write stays: the facade writes only the first.
    const saved = await this.reviews.saveFirstReply(
      location.id,
      input.review_id,
      dto.text,
      auditActorFromToken(ctx.user, location.id),
    );
    return toolText(
      [
        `Ответ сохранён: «${flatText(saved.replyText ?? dto.text)}».`,
        saved.status === ReviewStatus.PUBLISHED
          ? 'Он виден под отзывом на странице онлайн-записи. Клиенту отдельно ничего не уходит.'
          : 'Отзыв скрыт со страницы записи, поэтому ответ видно только в кабинете.',
        this.links.check(this.links.reviews(location.id, false)),
      ],
      { targetId: saved.id },
    );
  }
}
