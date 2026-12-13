/** Longest advance-booking window a location may set, in days. */
export const ADVANCE_BOOKING_WINDOW_MAX_DAYS = 365;

/** Choices of «Срок изменений»: minutes before the visit when guest changes close; 0 is until it starts. */
export const CLIENT_CHANGE_NOTICE_OPTIONS = [
  0, 60, 120, 180, 360, 720, 1440, 2880,
] as const;
