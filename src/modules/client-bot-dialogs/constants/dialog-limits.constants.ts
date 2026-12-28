/** Answers of the AI in one dialogue; then only buttons. */
export const DIALOG_ANSWERS = 20;
/** Answers the model has begun, with those a newer message has stopped: they cost the same. */
export const DIALOG_RUNS = 40;
/** Requests in a row that are not about the salon; then only buttons. */
export const DIALOG_OFF_TOPIC = 3;
export const DIALOG_HOURS = 24;
export const DIALOG_RETENTION_DAYS = 180;
/** Dialogues of the salon that tries its bot, in `TEST_DIALOG_DAYS`. */
export const TEST_DIALOGS = 30;
export const TEST_DIALOG_DAYS = 30;

export const DIALOG_STEPS = 6;
export const DIALOG_CALLS_PER_STEP = 4;
export const DIALOG_ANSWER_LENGTH = 700;
/** Characters of one tool answer the model reads. */
export const DIALOG_TOOL_ANSWER_LENGTH = 20_000;
/** Messages of the chat the model reads. */
export const TALK_MESSAGES = 40;
/** Services in the instructions; the others are found by words. */
export const LISTED_SERVICES = 60;
export const FOUND_SERVICES = 15;
export const LISTED_BOOKINGS = 5;
/** Days with their hours. */
export const LISTED_DAYS = 14;
/** Services of one visit. */
export const VISIT_SERVICES = 5;
