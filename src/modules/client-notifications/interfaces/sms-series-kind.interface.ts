import { SmsMessageKind } from '@prisma/client';

/** SMS about a whole series of group sessions. */
export type SmsSeriesKind = Extract<
  SmsMessageKind,
  'SERIES_ENROLLED' | 'SERIES_CHANGED' | 'SERIES_ENDED' | 'SERIES_LEFT'
>;
