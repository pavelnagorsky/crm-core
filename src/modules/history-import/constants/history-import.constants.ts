export const HISTORY_IMPORT_LOCK = 'history-import';

/** Each request of the run moves the end this far; a broken run closes itself. */
export const HISTORY_IMPORT_OPEN_MS = 2 * 60 * 60 * 1000;

export const HISTORY_STEPS_MAX = 50;
export const HISTORY_CLIENTS_MAX = 200;
export const HISTORY_PAGE_STATS_MAX = 2000;

export const HISTORY_AT_HEADER = 'x-history-at';
export const HISTORY_RUN_HEADER = 'x-history-run';

export const DAY_MS = 24 * 60 * 60 * 1000;
