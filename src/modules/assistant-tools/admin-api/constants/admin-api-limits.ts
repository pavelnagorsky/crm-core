/** Matches of api_search. */
export const API_SEARCH_LIMIT = 10;

/** Levels of `$ref` that api_describe opens. */
export const API_DESCRIBE_DEPTH = 2;

/** Characters of an api_call answer; longer ones are cut with a note. */
export const API_ANSWER_MAX = 50_000;

/** Levels of `$ref` of a request body that are checked before a change is offered. */
export const API_BODY_DEPTH = 6;

/** Characters of the data on the card of a change: more than that nobody reads before the press. */
export const API_CHANGE_MAX = 2_000;

/** Characters of an answer shown under the button of a change; a longer one is a record, not a result. */
export const API_NOTICE_MAX = 200;
