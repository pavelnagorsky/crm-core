import { AiFeature, AiNoticeKind } from '@prisma/client';
import { defineDomainEvent } from '../../domain-events/define-domain-event.js';

/**
 * The owners should know that the requests to the AI run out. Brand-wide, actor SYSTEM. Published in the transaction
 * that records the notice, once for each period and allowance.
 */
export const AiNoticeDue = defineDomainEvent<{
  feature: AiFeature;
  kind: AiNoticeKind;
  requests: {
    used: number;
    limit: number;
    /** YYYY-MM-DD; null: a trial is not renewed. */
    renewsOn: string | null;
  };
}>('ai.notice-due');

/** A feature cost Klendo as much as a day may cost: it is paused for everybody until midnight. No brand. */
export const AiPaused = defineDomainEvent<{
  feature: AiFeature;
  /** YYYY-MM-DD. */
  day: string;
  /** US dollars. */
  limit: number;
}>('ai.paused');
