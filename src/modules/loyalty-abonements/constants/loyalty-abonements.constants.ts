/** The pg-boss queue (and inbox consumer) of the booking events that write visits off abonements. */
export const ABONEMENT_EVENTS_QUEUE = 'loyalty-abonements.events';

/** Longest note on an abonement action (freeze, transfer, extension, write-off, refund). */
export const ABONEMENT_REASON_MAX_LENGTH = 500;

/** Most visits one manual write-off takes. */
export const ABONEMENT_WRITE_OFF_MAX_VISITS = 50;
