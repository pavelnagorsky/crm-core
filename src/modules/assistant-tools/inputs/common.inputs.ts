import { z } from 'zod';
import regularExpressions from '../../../shared/regular-expressions.js';
import { ToolPeriod } from '../enums/tool-period.enum.js';

/** A location of the connection; optional when it has only one. */
export const locationIdInput = z
  .uuid()
  .optional()
  .describe(
    'Location id from get_context. Optional when the connection has one location.',
  );

/** A calendar day in the location time zone. */
export const dayInput = z
  .string()
  .regex(regularExpressions.calendarDate, 'Дата в формате ГГГГ-ММ-ДД')
  .describe('Calendar day YYYY-MM-DD in the location time zone.');

/** Period word plus own dates for `custom`; future days are cut off for reports. */
export const periodInput = {
  period: z
    .enum(ToolPeriod)
    .default(ToolPeriod.LAST_30_DAYS)
    .describe(
      'Period word. Weeks start on Monday. "custom" needs from and to. The server computes dates in the location time zone.',
    ),
  from: dayInput
    .optional()
    .describe('First day of a custom period, YYYY-MM-DD.'),
  to: dayInput
    .optional()
    .describe('Last day of a custom period, inclusive, YYYY-MM-DD.'),
};

/** Page of a list: 20 rows each. */
export const pageInput = z
  .number()
  .int()
  .min(1)
  .max(1000)
  .default(1)
  .describe('Page number, 20 rows per page.');

/** A local start to the minute, as find_free_slots gives it in start_at. */
export const startAtInput = z
  .string()
  .regex(
    regularExpressions.localDateTimeMinutes,
    'Время в формате ГГГГ-ММ-ДДTЧЧ:ММ',
  )
  .describe(
    'Local start YYYY-MM-DDTHH:mm in the location time zone, as start_at of find_free_slots.',
  );

/** A booking as the model saw it: the id and the version of the line, so a change made meanwhile is noticed. */
export const bookingRefInput = {
  booking_id: z
    .uuid()
    .describe('booking_id from the end of a list_bookings or get_day line.'),
  version: z
    .number()
    .int()
    .min(0)
    .describe(
      'version from the same line. A booking changed since then is not touched: the answer gives it as it is now.',
    ),
};
