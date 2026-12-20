/** Sessions of a series exist this many days ahead; the nightly generator adds the rest. */
export const GROUP_SERIES_HORIZON_DAYS = 84;

/** Seats of a session at most (CHECK GroupSession_seats_check). */
export const GROUP_SESSION_SEATS_MAX = 200;

/** Names and phones of the waitlist are kept this long after the session. */
export const GROUP_WAITLIST_KEPT_DAYS = 30;

/** The reason of a cancellation goes into an SMS: one short phrase. */
export const GROUP_SESSION_REASON_MAX = 100;
