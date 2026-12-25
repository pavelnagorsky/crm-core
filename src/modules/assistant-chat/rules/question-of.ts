import { BadRequestException } from '@nestjs/common';
import { AskAssistantDto } from '../dto/ask-assistant.dto.js';
import {
  AssistantAsk,
  AssistantQuestion,
} from '../interfaces/assistant-question.interface.js';

/** The body names what is asked by the field it fills: exactly one of them. */
export function questionOf(dto: AskAssistantDto): AssistantQuestion {
  const { brandId, externalId, text, choice, retry, invite, reviewCard } = dto;
  const asked: AssistantAsk[] = [];
  if (text && brandId) asked.push({ kind: 'text', brandId, text });
  if (choice) asked.push({ kind: 'choice', ...choice });
  if (retry) asked.push({ kind: 'retry', requestId: retry });
  if (invite) asked.push({ kind: 'invite', ...invite });
  if (reviewCard) asked.push({ kind: 'reviewCard', cardId: reviewCard });
  if (asked.length !== 1)
    throw new BadRequestException(
      'Exactly one of text with brandId, choice, retry, invite and reviewCard is needed',
    );
  return { externalId, ask: asked[0] };
}
