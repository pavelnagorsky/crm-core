import { AiFeature, AiNoticeKind } from '@prisma/client';
import { defineDomainEvent } from '../../domain-events/define-domain-event.js';
import { AiCeilingStep } from '../enums/ai-ceiling-step.enum.js';

/**
 * The owners should know that the requests to the AI, or the dialogues of the AI for clients, run out. Brand-wide, actor
 * SYSTEM. Published in the transaction that records the notice, once for each period and allowance.
 */
export const AiNoticeDue = defineDomainEvent<{
  feature: AiFeature;
  kind: AiNoticeKind;
  requests: {
    used: number;
    limit: number;
    /** YYYY-MM-DD: the end of the period; null: a trial, it is not renewed. */
    renewsOn: string | null;
  };
}>('ai.notice-due');

/** What a feature costs Klendo reached a step of the ceiling of a day. No brand. */
export const AiPaused = defineDomainEvent<{
  feature: AiFeature;
  step: AiCeilingStep;
  /** YYYY-MM-DD. */
  day: string;
  /** US dollars. */
  limit: number;
}>('ai.paused');
