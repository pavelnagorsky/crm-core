import { AssistantRequest } from '@prisma/client';
import { TelegramAnswerExtras } from '../../telegram/interfaces/telegram-answer-extras.interface.js';
import { AnswerLink } from '../interfaces/answer-link.interface.js';
import { AnswerRecord } from '../interfaces/answer-record.interface.js';
import { splitReadyText } from './ready-text.js';

/** More of them would hide the answer on a phone. */
const RECORDS_SHOWN = 5;

/** The answer as the chat shows it. */
export function answerExtras({
  brandId,
  answer,
  records,
  link,
}: Pick<
  AssistantRequest,
  'brandId' | 'answer' | 'records' | 'link'
>): TelegramAnswerExtras {
  return {
    ...splitReadyText(answer ?? ''),
    brand: brandId,
    records: ((records ?? []) as unknown as AnswerRecord[]).slice(
      0,
      RECORDS_SHOWN,
    ),
    link: link as unknown as AnswerLink | null,
  };
}
