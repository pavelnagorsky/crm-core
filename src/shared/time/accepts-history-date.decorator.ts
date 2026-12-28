import { SetMetadata } from '@nestjs/common';

export const ACCEPTS_HISTORY_DATE = 'accepts-history-date';

/**
 * A cabinet operation a history import may run in the past with the `x-history-at` header (`HistoryClockInterceptor`).
 * Only for an operation that reads `actionNow()` everywhere: any other would silently write the date of today.
 */
export const AcceptsHistoryDate = (): MethodDecorator =>
  SetMetadata(ACCEPTS_HISTORY_DATE, true);
