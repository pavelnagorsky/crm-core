/** The queue of the payroll subscriber (`payroll-sync`): what `PAYROLL_SYNC_PENDING` waits for. */
export const PAYROLL_EARNINGS_QUEUE = 'payroll.earnings';

/** The prefix of the idempotency key of a row the payroll sync wrote. */
export const PAYROLL_SYNC_KEY_PREFIX = 'sync';

/** Line keys of commission sources; a group session has two lines, `:session` and `:attendees`. */
export const BOOKING_ITEM_LINE_PREFIX = 'booking-item:';
export const ORDER_ITEM_LINE_PREFIX = 'order-item:';
export const GROUP_SESSION_LINE_PREFIX = 'group-session:';
