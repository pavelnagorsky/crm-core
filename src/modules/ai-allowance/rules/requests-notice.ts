import { AiNoticeKind } from '@prisma/client';

const LOW_SHARE = 0.8;

/** What a business that has just used one more request should know; null: enough is left. */
export function requestsNotice(
  used: number,
  limit: number,
): AiNoticeKind | null {
  if (used >= limit) return AiNoticeKind.REQUESTS_OVER;
  return used >= limit * LOW_SHARE ? AiNoticeKind.REQUESTS_LOW : null;
}
