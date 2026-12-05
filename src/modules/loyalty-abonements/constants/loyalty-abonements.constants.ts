/** The pg-boss queue (and inbox consumer) of the booking events that write visits off abonements. */
export const ABONEMENT_EVENTS_QUEUE = 'loyalty-abonements.events';

/** Abonements a job handles per round; each runs in its own transaction. */
export const ABONEMENT_JOB_BATCH_SIZE = 100;

/** The client reminder and the staff summary go out from this local hour of the account zone. */
export const ABONEMENT_EXPIRING_NOTICE_HOUR = 12;

/** Longest note on an abonement action (freeze, transfer, extension, write-off, refund). */
export const ABONEMENT_REASON_MAX_LENGTH = 500;

/** Most visits one manual write-off takes. */
export const ABONEMENT_WRITE_OFF_MAX_VISITS = 50;
