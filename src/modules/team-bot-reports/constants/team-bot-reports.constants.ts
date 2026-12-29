/** Locations counted at once: one press must not take the whole connection pool. */
export const LOCATIONS_AT_ONCE = 2;
/** Of one location, for the same reason: some of them are several queries. */
export const READS_AT_ONCE = 2;

/** Products in one message; the rest are in the cabinet. */
export const STOCK_SHOWN = 15;
